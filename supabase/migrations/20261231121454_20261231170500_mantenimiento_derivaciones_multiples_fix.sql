/*
# Corrección del guardado de derivaciones múltiples

1. Objetivo
- Ajustar la variable interna que detecta si una derivación nueva se insertó realmente.
- Mantener el guardado atómico de varias personas y su trazabilidad sin duplicados.

2. Funciones modificadas
- `mantenimiento_asignar_incidencias(uuid, uuid[])`: usa un contador de filas insertadas para registrar historial únicamente cuando la persona no estaba ya derivada.
- `mantenimiento_asignar_incidencia(uuid, uuid)`: conserva su compatibilidad y delega en la función múltiple.

3. Seguridad
- Se mantienen la validación de autenticación, perfil derivador, destinatarios activos del centro Mantenimiento y la concesión exclusiva a `authenticated`.

4. Datos y compatibilidad
- No se modifican ni eliminan incidencias, derivaciones existentes ni historial.
*/

CREATE OR REPLACE FUNCTION public.mantenimiento_asignar_incidencias(p_incidencia_id uuid, p_asignados uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_nombre text;
  v_destino_id uuid;
  v_destino_nombre text;
  v_estado text;
  v_rows integer;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT mantenimiento_es_derivador() THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF p_incidencia_id IS NULL OR p_asignados IS NULL OR cardinality(p_asignados) = 0 THEN RAISE EXCEPTION 'ASSIGNEE_REQUIRED'; END IF;
  IF (SELECT count(DISTINCT value) FROM unnest(p_asignados) AS value) <> cardinality(p_asignados) THEN RAISE EXCEPTION 'ASSIGNEE_DUPLICATE'; END IF;
  SELECT estado INTO v_estado FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
  IF v_estado IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
  IF v_estado = 'resuelta' THEN RAISE EXCEPTION 'INCIDENT_RESUELTA'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_asignados) AS requested(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM user_profiles up
      JOIN empleados e ON e.user_id = up.id
      WHERE up.id = requested.id AND up.activo AND e.activo
        AND lower(btrim(e.centro_trabajo)) = 'mantenimiento'
    )
  ) THEN RAISE EXCEPTION 'TECNICO_INVALID'; END IF;

  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
  FOREACH v_destino_id IN ARRAY p_asignados LOOP
    SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_destino_nombre FROM user_profiles up WHERE up.id = v_destino_id;
    INSERT INTO mantenimiento_incidencia_asignaciones (incidencia_id, asignado_a_id, asignado_a_nombre, asignado_por_id, asignado_por_nombre)
    VALUES (p_incidencia_id, v_destino_id, v_destino_nombre, v_actor_id, COALESCE(v_actor_nombre, 'Usuario'))
    ON CONFLICT (incidencia_id, asignado_a_id) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, descripcion, actor_id, actor_nombre)
      VALUES (p_incidencia_id, 'asignacion', 'Derivada a ' || v_destino_nombre, v_actor_id, COALESCE(v_actor_nombre, 'Usuario'));
    END IF;
    UPDATE mantenimiento_incidencias
    SET asignado_a_id = v_destino_id, asignado_a_nombre = v_destino_nombre,
        asignado_por_id = v_actor_id, asignado_por_nombre = COALESCE(v_actor_nombre, 'Usuario'),
        asignado_en = now(), updated_at = now()
    WHERE id = p_incidencia_id;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencias(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencias(uuid, uuid[]) TO authenticated;
