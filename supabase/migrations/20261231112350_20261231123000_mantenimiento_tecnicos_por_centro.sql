/*
# Restringir destinatarios de mantenimiento por centro de trabajo

1. Objetivo
- Mantener la posibilidad de derivar únicamente para administración, RRHH y la
  persona que tenga simultáneamente los perfiles activos de mantenimiento y
  supervisor.
- Limitar el selector "Derivar a..." a empleados activos cuyo perfil de
  mantenimiento esté activo y cuyo centro de trabajo sea "Mantenimiento".
- Aplicar la misma comprobación en el servidor al guardar una derivación, para
  que no pueda saltarse desde una llamada directa a la base de datos.

2. Datos utilizados
- `user_profiles`: identidad, estado activo y perfiles del usuario.
- `empleados`: vinculación mediante `user_id`, estado activo y campo
  `centro_trabajo`.
- No se modifican ni eliminan usuarios, perfiles o asignaciones existentes.

3. Funciones modificadas
- `mantenimiento_tecnicos`: solo devuelve perfiles de mantenimiento activos
  vinculados a un empleado activo con centro de trabajo "Mantenimiento".
- `mantenimiento_asignar_incidencia`: rechaza cualquier destino que no cumpla
  exactamente la misma condición.

4. Seguridad
- La autorización del derivador sigue validándose con
  `mantenimiento_es_derivador()`.
- La condición del centro se valida en una función `SECURITY DEFINER`, no solo
  en la interfaz.
- Se mantienen los permisos de ejecución únicamente para usuarios
  autenticados.

5. Notas
- La comparación del centro ignora mayúsculas, minúsculas y espacios
  exteriores, para que "Mantenimiento" se trate igual que "mantenimiento".
- El usuario de prueba conserva su perfil de mantenimiento; al tener otro
  centro de trabajo no aparece como destinatario de incidencias de este centro.
*/

CREATE OR REPLACE FUNCTION mantenimiento_asignar_incidencia(p_incidencia_id uuid, p_asignado_a uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_nombre text;
  v_destino_nombre text;
  v_estado text;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT mantenimiento_es_derivador() THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF p_asignado_a IS NULL OR NOT EXISTS (
    SELECT 1
    FROM user_profiles up
    JOIN empleados e ON e.user_id = up.id
    WHERE up.id = p_asignado_a
      AND up.activo
      AND e.activo
      AND lower(btrim(e.centro_trabajo)) = 'mantenimiento'
      AND (up.role = 'mantenimiento' OR 'mantenimiento' = ANY(COALESCE(up.roles, ARRAY[]::text[])))
  ) THEN RAISE EXCEPTION 'TECNICO_INVALID'; END IF;
  SELECT estado INTO v_estado FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
  IF v_estado IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
  IF v_estado = 'resuelta' THEN RAISE EXCEPTION 'INCIDENT_RESUELTA'; END IF;
  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre
  FROM user_profiles up WHERE up.id = v_actor_id;
  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_destino_nombre
  FROM user_profiles up WHERE up.id = p_asignado_a;
  UPDATE mantenimiento_incidencias
  SET asignado_a_id = p_asignado_a,
      asignado_a_nombre = v_destino_nombre,
      asignado_por_id = v_actor_id,
      asignado_por_nombre = COALESCE(v_actor_nombre, 'Usuario'),
      asignado_en = now(),
      updated_at = now()
  WHERE id = p_incidencia_id;
  INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, descripcion, actor_id, actor_nombre)
  VALUES (p_incidencia_id, 'asignacion', 'Derivada a ' || v_destino_nombre, v_actor_id, COALESCE(v_actor_nombre, 'Usuario'));
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_tecnicos()
RETURNS TABLE(id uuid, nombre text, email text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT mantenimiento_es_derivador() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT up.id, COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') AS nombre, up.email
  FROM user_profiles up
  JOIN empleados e ON e.user_id = up.id
  WHERE up.activo
    AND e.activo
    AND lower(btrim(e.centro_trabajo)) = 'mantenimiento'
    AND (up.role = 'mantenimiento' OR 'mantenimiento' = ANY(COALESCE(up.roles, ARRAY[]::text[])))
  ORDER BY 2;
END;
$$;

REVOKE EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_tecnicos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_tecnicos() TO authenticated;
