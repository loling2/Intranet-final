/*
# Avisos de "hay algo nuevo" para Formación y Mis Documentos

1. Qué hace
- Crea la función `notificar_empleados` para que el personal (RRHH, Formación, Prevención,
  Administración) pueda crear avisos en `notificaciones_empleado` para uno o varios empleados.
- Hoy la tabla solo permite insertar desde roles admin/rrhh/prevencion; quien asigna cursos
  tiene el rol "formacion", así que sin esta función el aviso de nuevo curso fallaría.

2. Seguridad
- La función comprueba que quien la llama tenga un perfil activo con rol de personal
  (admin, rrhh, rrhh_gerontalia, formacion, prevencion, administracion). Si no, error.
- Valida el tipo de aviso (solo formacion/documento/nomina/prl) y el título.
- SECURITY DEFINER con search_path fijo; EXECUTE retirado de PUBLIC/anon y concedido
  solo a authenticated.
*/

CREATE OR REPLACE FUNCTION notificar_empleados(p_user_ids uuid[], p_tipo text, p_titulo text, p_descripcion text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND activo = true
      AND role = ANY (ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text, 'formacion'::text, 'prevencion'::text, 'administracion'::text])
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_tipo NOT IN ('formacion', 'documento', 'nomina', 'prl') THEN
    RAISE EXCEPTION 'Tipo de aviso no valido';
  END IF;

  IF p_titulo IS NULL OR length(trim(p_titulo)) = 0 OR length(p_titulo) > 200 THEN
    RAISE EXCEPTION 'Titulo no valido';
  END IF;

  INSERT INTO notificaciones_empleado (user_id, tipo, titulo, descripcion, leida)
  SELECT uid, p_tipo, p_titulo, p_descripcion, false
  FROM unnest(p_user_ids) AS uid
  WHERE uid IS NOT NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION notificar_empleados(uuid[], text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION notificar_empleados(uuid[], text, text, text) TO authenticated;
