/*
# Restauración protegida de residentes borrados

## Resumen
Añade la recuperación de residentes enviados a la papelera lógica del CRM. La
restauración exige el PIN del usuario autenticado, comprueba sus permisos en el
servidor y conserva la trazabilidad de la persona que realizó la acción.

## 1. Nueva operación
- `crm_restaurar_residente(uuid, text)`: vuelve a activar un residente borrado,
  elimina su marca de papelera y registra la acción en `audit_logs`.
- Solo pueden usarla usuarios activos con los mismos perfiles gestores que ya
  pueden enviar residentes a la papelera.
- El PIN se valida contra el perfil de la sesión; el navegador no puede indicar
  quién realizó la restauración.

## 2. Seguridad
- La función es `SECURITY DEFINER` con `search_path` fijo.
- Se verifica `auth.uid()`, el PIN, el permiso de gestión y la visibilidad del
  residente antes de modificarlo.
- El residente debe estar realmente borrado; la operación es atómica y bloquea
  la fila durante la comprobación.
- No se eliminan datos del residente ni se concede acceso directo a las columnas
  protegidas.

## 3. Auditoría
- Crea un evento `residente_restored` en `audit_logs` con el usuario, nombre,
  fecha, residente y descripción de la restauración.
*/

CREATE OR REPLACE FUNCTION public.crm_restaurar_residente(
  p_residente_id uuid,
  p_pin text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_profile record;
  v_residente record;
BEGIN
  IF p_pin IS NULL OR length(trim(p_pin)) = 0 THEN
    RAISE EXCEPTION 'PIN_REQUIRED';
  END IF;

  SELECT up.id, up.nombre, up.email
  INTO v_profile
  FROM public.user_profiles up
  WHERE up.id = auth.uid()
    AND up.activo = true
    AND up.pin = trim(p_pin)
    AND (
      up.role IN (
        'admin', 'rrhh', 'prevencion', 'supervisor', 'coordinador',
        'rrhh_gerontalia', 'administrador_gerontalia',
        'supervisor_gerontalia', 'prevencion_gerontalia'
      )
      OR up.roles && ARRAY[
        'admin', 'rrhh', 'prevencion', 'supervisor', 'coordinador',
        'rrhh_gerontalia', 'administrador_gerontalia',
        'supervisor_gerontalia', 'prevencion_gerontalia'
      ]::text[]
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PIN_INVALID';
  END IF;

  IF NOT public.crm_puede_ver_residente(p_residente_id) THEN
    RAISE EXCEPTION 'RESIDENT_NOT_VISIBLE';
  END IF;

  SELECT us.id, us.nombre, us.apellidos, us.borrado_at
  INTO v_residente
  FROM public.usuarios_servicios us
  WHERE us.id = p_residente_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESIDENT_NOT_FOUND';
  END IF;

  IF v_residente.borrado_at IS NULL THEN
    RAISE EXCEPTION 'RESIDENT_NOT_DELETED';
  END IF;

  UPDATE public.usuarios_servicios
  SET activo = true,
      borrado_at = NULL,
      borrado_por = NULL,
      updated_at = now()
  WHERE id = p_residente_id;

  INSERT INTO public.audit_logs (
    evento, descripcion, autor_id, autor_nombre, autor_email,
    entidad, entidad_id, metadata
  ) VALUES (
    'residente_restored',
    'Residente restaurado y puesto de nuevo en activos',
    auth.uid(),
    v_profile.nombre,
    COALESCE(v_profile.email, ''),
    'usuarios_servicios',
    p_residente_id::text,
    jsonb_build_object(
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'restaurado', true
    )
  );

  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_restaurar_residente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_restaurar_residente(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_crm_residente_logs()
RETURNS TABLE (
  id uuid,
  evento text,
  descripcion text,
  autor_nombre text,
  autor_email text,
  entidad_id text,
  metadata jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.activo = true
      AND (
        up.role = 'admin'
        OR up.roles && ARRAY['admin']::text[]
      )
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  RETURN QUERY
  SELECT l.id, l.evento, l.descripcion, l.autor_nombre, l.autor_email,
    l.entidad_id, l.metadata, l.created_at
  FROM public.audit_logs l
  WHERE l.entidad = 'usuarios_servicios'
    AND l.evento IN ('residente_deleted', 'residente_restored', 'residente_status_changed')
  ORDER BY l.created_at DESC
  LIMIT 500;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_crm_residente_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_residente_logs() TO authenticated;