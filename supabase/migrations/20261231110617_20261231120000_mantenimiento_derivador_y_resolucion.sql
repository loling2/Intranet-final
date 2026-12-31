/*
# Derivación restringida y resolución con texto en incidencias de mantenimiento

1. Objetivo
- La derivación ("Derivar a...") queda limitada a: admin, RRHH, y la persona que
  tenga a la vez los perfiles 'mantenimiento' y 'supervisor' (caso de Oswaldo).
- Añade el texto de resolución ("qué pasó y cómo se resolvió") a la incidencia,
  guardado al finalizar junto con el PIN y registrado en la trazabilidad.
- El historial (fecha y hora de cada paso) ya existía; ahora la resolución queda
  también en el historial.

2. Tablas modificadas
- `mantenimiento_incidencias`: columna nueva `resolucion` (texto libre, opcional),
  visible para quien ya puede ver la incidencia. No se borra ni altera nada más.

3. Funciones nuevas
- `mantenimiento_es_derivador()`: cierto si el usuario es admin/rrhh (rol principal
  o en la lista de roles) o tiene a la vez 'mantenimiento' y 'supervisor'.

4. Funciones modificadas
- `mantenimiento_asignar_incidencia`: ahora exige `mantenimiento_es_derivador()`
  (antes cualquier admin/rrhh/supervisor/coordinador podía derivar).
- `mantenimiento_tecnicos`: solo devuelve la lista de técnicos a quien puede derivar.
- `mantenimiento_cambiar_estado`: parámetro nuevo `p_resolucion`; al finalizar
  guarda el texto y lo añade a la descripción del historial.

5. Seguridad
- RLS SELECT sin cambios: los supervisores ya veían todo y el técnico asignado
  sigue viendo lo suyo.
- EXECUTE revocado a PUBLIC/anon y concedido a `authenticated` en las funciones.
- La firma antigua de 3 argumentos de `mantenimiento_cambiar_estado` se elimina
  para que solo exista la versión con resolución.

6. Notas
- Migración idempotente; no se modifica ningún dato existente.
*/

ALTER TABLE mantenimiento_incidencias
  ADD COLUMN IF NOT EXISTS resolucion text;

CREATE OR REPLACE FUNCTION mantenimiento_es_derivador()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
SELECT EXISTS (
  SELECT 1 FROM user_profiles
  WHERE id = auth.uid()
    AND (
      role IN ('admin', 'rrhh')
      OR roles && ARRAY['admin', 'rrhh']::text[]
      OR (
        (role = 'mantenimiento' OR 'mantenimiento' = ANY(roles))
        AND (role = 'supervisor' OR 'supervisor' = ANY(roles))
      )
    )
);
$$;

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
  SELECT 1 FROM user_profiles up
  WHERE up.id = p_asignado_a
    AND up.activo
    AND (up.role = 'mantenimiento' OR 'mantenimiento' = ANY(up.roles))
) THEN RAISE EXCEPTION 'TECNICO_INVALID'; END IF;
SELECT estado INTO v_estado FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
IF v_estado IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
IF v_estado = 'resuelta' THEN RAISE EXCEPTION 'INCIDENT_RESUELTA'; END IF;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_destino_nombre FROM user_profiles up WHERE up.id = p_asignado_a;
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
WHERE up.activo
  AND (up.role = 'mantenimiento' OR 'mantenimiento' = ANY(up.roles))
ORDER BY 2;
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_cambiar_estado(p_incidencia_id uuid, p_estado text, p_pin text DEFAULT NULL, p_resolucion text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
v_actor_id uuid := auth.uid();
v_actor_nombre text;
v_pin_id uuid;
v_pin_nombre text;
v_anterior text;
v_centro_id uuid;
v_resolucion text;
BEGIN
IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
IF p_estado NOT IN ('pendiente', 'en_proceso', 'resuelta') THEN RAISE EXCEPTION 'STATE_INVALID'; END IF;
SELECT estado, centro_id INTO v_anterior, v_centro_id FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
IF v_anterior IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
IF NOT (
  crm_es_gestor()
  OR (
    NOT mantenimiento_es_tecnico()
    AND EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = v_centro_id)
  )
  OR EXISTS (SELECT 1 FROM mantenimiento_incidencias mi WHERE mi.id = p_incidencia_id AND mi.asignado_a_id = v_actor_id)
) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
IF v_anterior = p_estado THEN RETURN; END IF;
v_resolucion := NULLIF(btrim(coalesce(p_resolucion, '')), '');
IF p_estado = 'resuelta' THEN
SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre FROM validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp LIMIT 1;
IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;
END IF;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
UPDATE mantenimiento_incidencias
SET estado = p_estado, updated_at = now(), fecha_resolucion = CASE WHEN p_estado = 'resuelta' THEN now() ELSE NULL END,
resolucion = CASE WHEN p_estado = 'resuelta' THEN v_resolucion ELSE NULL END,
resuelto_por_id = CASE WHEN p_estado = 'resuelta' THEN v_actor_id ELSE NULL END,
resuelto_por_nombre = CASE WHEN p_estado = 'resuelta' THEN COALESCE(v_actor_nombre, 'Usuario') ELSE NULL END,
resuelto_con_pin_id = CASE WHEN p_estado = 'resuelta' THEN v_pin_id ELSE NULL END,
resuelto_con_pin_nombre = CASE WHEN p_estado = 'resuelta' THEN btrim(v_pin_nombre) ELSE NULL END
WHERE id = p_incidencia_id;
INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, estado_anterior, estado_nuevo, descripcion, actor_id, actor_nombre, pin_id, pin_nombre)
VALUES (
  p_incidencia_id, 'estado', v_anterior, p_estado,
  CASE WHEN p_estado = 'resuelta' AND v_resolucion IS NOT NULL THEN 'Finalizada: ' || v_resolucion ELSE 'Cambio de estado' END,
  v_actor_id, COALESCE(v_actor_nombre, 'Usuario'), v_pin_id, btrim(v_pin_nombre)
);
END;
$$;

DROP FUNCTION IF EXISTS mantenimiento_cambiar_estado(uuid, text, text);

REVOKE EXECUTE ON FUNCTION mantenimiento_es_derivador() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_tecnicos() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_es_derivador() TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_tecnicos() TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text, text) TO authenticated;
