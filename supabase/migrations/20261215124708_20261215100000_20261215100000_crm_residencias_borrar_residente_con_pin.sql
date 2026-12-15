/*
# Borrado protegido de expedientes en CRM-Residencias

## 1. Resumen
- El botón "Eliminar expediente" de CRM-Residencias intentaba un borrado directo
  desde el navegador, que la base de datos rechazaba en silencio cuando el perfil
  profesional del usuario no tenía el permiso de "borrar" sobre la pestaña de
  residentes. El expediente parecía no eliminarse sin dar ningún aviso claro.
- Se crea una operación de servidor `crm_residencias_borrar_residente(uuid, text)`
  que valida la sesión, el permiso y el PIN, elimina el expediente (las tablas
  relacionadas se borran en cascada) y registra la acción en
  `crm_residencias_logs`.

## 2. Seguridad
- Función `SECURITY DEFINER` con `search_path` fijo; el actor y el PIN se toman de
  la sesión y de la validación de PIN de la intranet, nunca de parámetros.
- Solo puede ejecutarla quien ya tiene acceso de gestión a CRM-Residencias:
  admin/RRHH, el perfil `crm_residencias`, o un rol profesional con permiso de
  borrado en la pestaña de residentes.
- Errores devueltos como filas `{success, error_code}`: AUTH_REQUIRED,
  NOT_AUTHORIZED, PIN_INCORRECTO, RESIDENT_NOT_FOUND.
- `REVOKE EXECUTE ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated`.

## 3. Auditoría
- Antes de borrar, inserta un evento `residente_deleted` en `crm_residencias_logs`
  con el titular del PIN, fecha y hora, y el nombre del residente en los metadatos,
  de modo que el registro sobreviva al borrado del expediente.
*/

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

  INSERT INTO public.crm_residencias_logs (
    residente_id, evento, descripcion, autor_id, autor_nombre, autor_email, metadata
  ) VALUES (
    p_residente_id,
    'residente_deleted',
    'Expediente eliminado de CRM-Residencias',
    v_pin_user_id,
    v_pin_nombre,
    '',
    jsonb_build_object(
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'residente_codigo', v_residente.codigo,
      'centro_id', v_residente.centro_id
    )
  );

  DELETE FROM public.crm_residencias_residentes
  WHERE id = p_residente_id;

  RETURN QUERY SELECT true, 'OK';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) TO authenticated;
