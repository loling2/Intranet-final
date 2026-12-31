/*
# Mostrar todos los destinatarios del centro de mantenimiento

1. Objetivo
- Mantener la derivación restringida a usuarios autorizados: administración,
  RRHH o la cuenta con los perfiles activos de supervisor y mantenimiento.
- Mostrar en "Derivar a..." a todos los usuarios activos cuyo centro de trabajo
  sea "Mantenimiento".

2. Funciones modificadas
- `mantenimiento_tecnicos`: devuelve todos los perfiles activos vinculados a
  empleados activos del centro de trabajo "Mantenimiento".
- `mantenimiento_asignar_incidencia`: permite asignar únicamente a un usuario
  activo cuyo empleado activo pertenezca a ese centro.

3. Seguridad
- El permiso para abrir y ejecutar la derivación no cambia y continúa
  validándose con `mantenimiento_es_derivador()`.
- La restricción del centro se mantiene en el servidor, tanto al listar como al
  guardar la asignación.
- Se mantienen los permisos de ejecución únicamente para usuarios
  autenticados.

4. Datos
- No se cambian perfiles, centros, empleados ni incidencias existentes.
- El usuario de prueba permanece sin cambios.

5. Notas
- La comparación del centro ignora mayúsculas, minúsculas y espacios exteriores.
- La lista incluye los usuarios activos del centro aunque no tengan asignado el
  perfil de mantenimiento; el centro de trabajo es el criterio solicitado para
  los destinatarios.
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
  ORDER BY 2;
END;
$$;

REVOKE EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_tecnicos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_tecnicos() TO authenticated;
