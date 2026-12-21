/*
# Papelera lógica para expedientes de CRM-Residencias (borrar, restaurar y activar/desactivar)

## 1. Resumen
- Replica en CRM-Residencias el modelo ya existente en el CRM principal: los
  expedientes ya no se destruyen al eliminarlos, sino que pasan a una papelera
  lógica desde la que pueden restaurarse con PIN.
- Añade pestañas Activos / Inactivos / Borrados en la aplicación y tres
  operaciones de servidor protegidas para cambiar de estado.

## 2. Cambios en `crm_residencias_residentes`
- `borrado_at` (timestamptz nullable): momento en que el expediente se envió a la papelera.
- `borrado_por` (uuid nullable): titular del PIN que realizó el borrado (referencia a `user_profiles`).
- `activo` sigue separando Activos e Inactivos dentro de los no borrados.
- Índice nuevo sobre `borrado_at` para filtrar la papelera con rapidez.
- Se retira el permiso de borrado físico directo sobre la tabla para usuarios
  autenticados: la única vía de borrado es la función protegida, que ahora hace
  borrado lógico y conserva notas, tratamientos, incidencias y demás datos.

## 3. Operaciones de servidor (todas SECURITY DEFINER, search_path fijo)
- `crm_residencias_borrar_residente(uuid, text)`: reemplaza el borrado físico por
  borrado lógico. Valida sesión, permiso y PIN de la intranet (cualquier PIN
  activo), marca `activo = false`, `borrado_at = now()`, `borrado_por` y registra
  un evento `residente_deleted` en `crm_residencias_logs`.
- `crm_residencias_restaurar_residente(uuid, text)`: nueva. Exige PIN de la
  intranet, exige que el expediente esté en la papelera (si no, RESIDENT_NOT_DELETED),
  restaura `activo = true` y limpia `borrado_at`/`borrado_por`. Registra
  `residente_restored` en `crm_residencias_logs`.
- `crm_residencias_toggle_residente_activo(uuid, boolean)`: nueva, sin PIN (igual
  que en el CRM principal). Solo para quien tiene permiso de edición sobre
  residentes; rechaza expedientes en la papelera (RESIDENT_DELETED). Registra
  `residente_status_changed` con el usuario de la sesión como autor.
- Errores devueltos como filas `{success, error_code}`: AUTH_REQUIRED,
  NOT_AUTHORIZED, PIN_INCORRECTO, RESIDENT_NOT_FOUND, RESIDENT_ALREADY_DELETED,
  RESIDENT_NOT_DELETED, RESIDENT_DELETED.

## 4. Seguridad
- `REVOKE EXECUTE ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated`
  en las tres funciones; el actor y el PIN se validan en el servidor, nunca de
  parámetros del navegador.
- Los eventos de `crm_residencias_logs` solo pueden escribirse desde funciones
  SECURITY DEFINER (las políticas de la tabla ya lo garantizan).
- No se eliminan filas ni se destruyen datos existentes.
*/

ALTER TABLE public.crm_residencias_residentes
  ADD COLUMN IF NOT EXISTS borrado_at timestamptz,
  ADD COLUMN IF NOT EXISTS borrado_por uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_crm_residencias_residentes_borrado_at
  ON public.crm_residencias_residentes(borrado_at);

REVOKE DELETE ON public.crm_residencias_residentes FROM authenticated;

CREATE OR REPLACE FUNCTION public.crm_residencias_borrar_residente(
  p_residente_id uuid,
  p_pin text
)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session_user_id uuid := auth.uid();
  v_pin_user_id uuid;
  v_pin_nombre text;
  v_residente public.crm_residencias_residentes;
BEGIN
  IF v_session_user_id IS NULL THEN
    RETURN QUERY SELECT false, 'AUTH_REQUIRED';
    RETURN;
  END IF;

  IF NOT (
    public.crm_residencias_es_admin_o_rrhh()
    OR public.crm_residencias_tiene_permiso('residentes', 'borrar')
    OR EXISTS (
      SELECT 1
      FROM public.user_profiles up
      WHERE up.id = v_session_user_id
        AND up.activo = true
        AND (up.role = 'crm_residencias' OR 'crm_residencias' = ANY (COALESCE(up.roles, ARRAY[]::text[])))
    )
  ) THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  SELECT vp.id, vp.nombre
  INTO v_pin_user_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp
  LIMIT 1;

  IF v_pin_user_id IS NULL OR nullif(btrim(coalesce(v_pin_nombre, '')), '') IS NULL THEN
    RETURN QUERY SELECT false, 'PIN_INCORRECTO';
    RETURN;
  END IF;

  SELECT r.*
  INTO v_residente
  FROM public.crm_residencias_residentes r
  WHERE r.id = p_residente_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
    RETURN;
  END IF;

  IF v_residente.borrado_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'RESIDENT_ALREADY_DELETED';
    RETURN;
  END IF;

  UPDATE public.crm_residencias_residentes
  SET activo = false,
      borrado_at = now(),
      borrado_por = v_pin_user_id
  WHERE id = p_residente_id;

  INSERT INTO public.crm_residencias_logs (
    residente_id, evento, descripcion, autor_id, autor_nombre, autor_email, metadata
  ) VALUES (
    p_residente_id,
    'residente_deleted',
    'Expediente enviado a la papelera de CRM-Residencias',
    v_pin_user_id,
    v_pin_nombre,
    '',
    jsonb_build_object(
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'residente_codigo', v_residente.codigo,
      'centro_id', v_residente.centro_id,
      'borrado_logico', true
    )
  );

  RETURN QUERY SELECT true, 'OK';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_residencias_restaurar_residente(
  p_residente_id uuid,
  p_pin text
)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session_user_id uuid := auth.uid();
  v_pin_user_id uuid;
  v_pin_nombre text;
  v_residente public.crm_residencias_residentes;
BEGIN
  IF v_session_user_id IS NULL THEN
    RETURN QUERY SELECT false, 'AUTH_REQUIRED';
    RETURN;
  END IF;

  IF NOT (
    public.crm_residencias_es_admin_o_rrhh()
    OR public.crm_residencias_tiene_permiso('residentes', 'borrar')
    OR EXISTS (
      SELECT 1
      FROM public.user_profiles up
      WHERE up.id = v_session_user_id
        AND up.activo = true
        AND (up.role = 'crm_residencias' OR 'crm_residencias' = ANY (COALESCE(up.roles, ARRAY[]::text[])))
    )
  ) THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  SELECT vp.id, vp.nombre
  INTO v_pin_user_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp
  LIMIT 1;

  IF v_pin_user_id IS NULL OR nullif(btrim(coalesce(v_pin_nombre, '')), '') IS NULL THEN
    RETURN QUERY SELECT false, 'PIN_INCORRECTO';
    RETURN;
  END IF;

  SELECT r.*
  INTO v_residente
  FROM public.crm_residencias_residentes r
  WHERE r.id = p_residente_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
    RETURN;
  END IF;

  IF v_residente.borrado_at IS NULL THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_DELETED';
    RETURN;
  END IF;

  UPDATE public.crm_residencias_residentes
  SET activo = true,
      borrado_at = NULL,
      borrado_por = NULL
  WHERE id = p_residente_id;

  INSERT INTO public.crm_residencias_logs (
    residente_id, evento, descripcion, autor_id, autor_nombre, autor_email, metadata
  ) VALUES (
    p_residente_id,
    'residente_restored',
    'Expediente restaurado desde la papelera de CRM-Residencias',
    v_pin_user_id,
    v_pin_nombre,
    '',
    jsonb_build_object(
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'residente_codigo', v_residente.codigo,
      'centro_id', v_residente.centro_id
    )
  );

  RETURN QUERY SELECT true, 'OK';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_restaurar_residente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_restaurar_residente(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_residencias_toggle_residente_activo(
  p_residente_id uuid,
  p_activo boolean
)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session_user_id uuid := auth.uid();
  v_autor_nombre text;
  v_autor_email text;
  v_residente public.crm_residencias_residentes;
BEGIN
  IF v_session_user_id IS NULL THEN
    RETURN QUERY SELECT false, 'AUTH_REQUIRED';
    RETURN;
  END IF;

  IF NOT (
    public.crm_residencias_es_admin_o_rrhh()
    OR public.crm_residencias_tiene_permiso('residentes', 'editar')
    OR EXISTS (
      SELECT 1
      FROM public.user_profiles up
      WHERE up.id = v_session_user_id
        AND up.activo = true
        AND (up.role = 'crm_residencias' OR 'crm_residencias' = ANY (COALESCE(up.roles, ARRAY[]::text[])))
    )
  ) THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  SELECT r.*
  INTO v_residente
  FROM public.crm_residencias_residentes r
  WHERE r.id = p_residente_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
    RETURN;
  END IF;

  IF v_residente.borrado_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'RESIDENT_DELETED';
    RETURN;
  END IF;

  UPDATE public.crm_residencias_residentes
  SET activo = p_activo
  WHERE id = p_residente_id;

  SELECT up.nombre, up.email
  INTO v_autor_nombre, v_autor_email
  FROM public.user_profiles up
  WHERE up.id = v_session_user_id;

  INSERT INTO public.crm_residencias_logs (
    residente_id, evento, descripcion, autor_id, autor_nombre, autor_email, metadata
  ) VALUES (
    p_residente_id,
    'residente_status_changed',
    CASE WHEN p_activo THEN 'Expediente marcado como activo' ELSE 'Expediente marcado como inactivo' END,
    v_session_user_id,
    COALESCE(v_autor_nombre, ''),
    COALESCE(v_autor_email, ''),
    jsonb_build_object(
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'residente_codigo', v_residente.codigo,
      'centro_id', v_residente.centro_id,
      'activo', p_activo
    )
  );

  RETURN QUERY SELECT true, 'OK';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_toggle_residente_activo(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_toggle_residente_activo(uuid, boolean) TO authenticated;