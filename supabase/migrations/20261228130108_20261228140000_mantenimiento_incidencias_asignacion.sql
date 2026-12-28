/*
# Derivación de incidencias de mantenimiento a un técnico asignado

1. Objetivo
- Permite que un gestor (admin, RRHH, supervisor o coordinador) derive cada incidencia de mantenimiento a la persona que la va a resolver.
- El técnico asignado verá SOLO las incidencias que le fueron asignadas (además de las que él mismo haya creado). Los gestores siguen viéndolo todo.

2. Tablas modificadas
- `mantenimiento_incidencias`: columnas nuevas `asignado_a_id` (uuid del técnico), `asignado_a_nombre`, `asignado_por_id`, `asignado_por_nombre`, `asignado_en` (fecha de la derivación). Índice sobre `asignado_a_id`.

3. Funciones nuevas
- `mantenimiento_es_tecnico()`: cierto si el usuario actual tiene el rol 'mantenimiento' y no es gestor.
- `mantenimiento_asignar_incidencia(p_incidencia_id, p_asignado_a)`: solo gestores; valida que el destino sea un usuario activo de mantenimiento, rechaza incidencias ya resueltas y registra el cambio en el historial.
- `mantenimiento_tecnicos()`: lista de técnicos activos para el selector de derivación (solo gestores).

4. Funciones modificadas
- `mantenimiento_cambiar_estado`, `mantenimiento_agregar_anotacion`, `mantenimiento_registrar_foto`: el técnico asignado a una incidencia ahora puede cambiar su estado, anotar y adjuntar fotos en esa incidencia (solo en la suya). El personal por centro que no sea de mantenimiento mantiene el acceso anterior.

5. Seguridad (RLS)
- Nueva política SELECT en `mantenimiento_incidencias`: gestores y creador ven todo; el técnico solo lo asignado a él o creado por él; el resto del personal solo si tiene el centro asignado y NO es técnico de mantenimiento.
- Mismos criterios aplicados a las políticas SELECT de fotos, notas e historial.
- Revocación de EXECUTE a PUBLIC/anon en las funciones nuevas y concesión a `authenticated`.

6. Notas
- Migración idempotente: columnas con IF NOT EXISTS y políticas con DROP previo.
- No se borra ni modifica ningún dato existente; las incidencias sin asignar siguen visibles para gestores y creador.
*/

ALTER TABLE mantenimiento_incidencias
  ADD COLUMN IF NOT EXISTS asignado_a_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS asignado_a_nombre text,
  ADD COLUMN IF NOT EXISTS asignado_por_id uuid,
  ADD COLUMN IF NOT EXISTS asignado_por_nombre text,
  ADD COLUMN IF NOT EXISTS asignado_en timestamptz;

CREATE INDEX IF NOT EXISTS mantenimiento_incidencias_asignado_idx ON mantenimiento_incidencias (asignado_a_id);

CREATE OR REPLACE FUNCTION mantenimiento_es_tecnico()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
SELECT EXISTS (
  SELECT 1 FROM user_profiles
  WHERE id = auth.uid()
    AND NOT (
      role IN ('admin', 'rrhh', 'supervisor', 'coordinador')
      OR roles && ARRAY['admin', 'rrhh', 'supervisor', 'coordinador']::text[]
    )
    AND (role = 'mantenimiento' OR 'mantenimiento' = ANY(roles))
);
$$;

DROP POLICY IF EXISTS "mantenimiento_incidencias_select_scope" ON mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_select_scope"
ON mantenimiento_incidencias FOR SELECT
TO authenticated
USING (
  creado_por_id = auth.uid()
  OR crm_es_gestor()
  OR asignado_a_id = auth.uid()
  OR (
    NOT mantenimiento_es_tecnico()
    AND EXISTS (
      SELECT 1 FROM crm_usuario_centros ucc
      WHERE ucc.user_id = auth.uid()
        AND ucc.centro_id = mantenimiento_incidencias.centro_id
    )
  )
);

DROP POLICY IF EXISTS "mantenimiento_fotos_select_scope" ON mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_select_scope"
ON mantenimiento_incidencia_fotos FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_fotos.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR mi.asignado_a_id = auth.uid()
        OR (
          NOT mantenimiento_es_tecnico()
          AND EXISTS (
            SELECT 1 FROM crm_usuario_centros ucc
            WHERE ucc.user_id = auth.uid()
              AND ucc.centro_id = mi.centro_id
          )
        )
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_notas_select_scope" ON mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_select_scope"
ON mantenimiento_incidencia_notas FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_notas.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR mi.asignado_a_id = auth.uid()
        OR (
          NOT mantenimiento_es_tecnico()
          AND EXISTS (
            SELECT 1 FROM crm_usuario_centros ucc
            WHERE ucc.user_id = auth.uid()
              AND ucc.centro_id = mi.centro_id
          )
        )
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_historial_select_scope" ON mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_select_scope"
ON mantenimiento_incidencia_historial FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_historial.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR mi.asignado_a_id = auth.uid()
        OR (
          NOT mantenimiento_es_tecnico()
          AND EXISTS (
            SELECT 1 FROM crm_usuario_centros ucc
            WHERE ucc.user_id = auth.uid()
              AND ucc.centro_id = mi.centro_id
          )
        )
      )
  )
);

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
IF NOT crm_es_gestor() THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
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
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
SELECT up.id, COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') AS nombre, up.email
FROM user_profiles up
WHERE up.activo
  AND (up.role = 'mantenimiento' OR 'mantenimiento' = ANY(up.roles))
ORDER BY 2;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_cambiar_estado(p_incidencia_id uuid, p_estado text, p_pin text DEFAULT NULL)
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
IF p_estado = 'resuelta' THEN
SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre FROM validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp LIMIT 1;
IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;
END IF;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
UPDATE mantenimiento_incidencias
SET estado = p_estado, updated_at = now(), fecha_resolucion = CASE WHEN p_estado = 'resuelta' THEN now() ELSE NULL END,
resuelto_por_id = CASE WHEN p_estado = 'resuelta' THEN v_actor_id ELSE NULL END,
resuelto_por_nombre = CASE WHEN p_estado = 'resuelta' THEN COALESCE(v_actor_nombre, 'Usuario') ELSE NULL END,
resuelto_con_pin_id = CASE WHEN p_estado = 'resuelta' THEN v_pin_id ELSE NULL END,
resuelto_con_pin_nombre = CASE WHEN p_estado = 'resuelta' THEN btrim(v_pin_nombre) ELSE NULL END
WHERE id = p_incidencia_id;
INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, estado_anterior, estado_nuevo, descripcion, actor_id, actor_nombre, pin_id, pin_nombre)
VALUES (p_incidencia_id, 'estado', v_anterior, p_estado, 'Cambio de estado', v_actor_id, COALESCE(v_actor_nombre, 'Usuario'), v_pin_id, btrim(v_pin_nombre));
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_agregar_anotacion(p_incidencia_id uuid, p_contenido text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
v_actor_id uuid := auth.uid();
v_actor_nombre text;
v_id uuid;
v_centro_id uuid;
BEGIN
IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
IF nullif(btrim(coalesce(p_contenido, '')), '') IS NULL THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
SELECT centro_id INTO v_centro_id FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
IF v_centro_id IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
IF NOT (
  crm_es_gestor()
  OR (
    NOT mantenimiento_es_tecnico()
    AND EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = v_centro_id)
  )
  OR EXISTS (SELECT 1 FROM mantenimiento_incidencias mi WHERE mi.id = p_incidencia_id AND mi.asignado_a_id = v_actor_id)
) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
INSERT INTO mantenimiento_incidencia_notas (incidencia_id, contenido, autor_id, autor_nombre)
VALUES (p_incidencia_id, btrim(p_contenido), v_actor_id, COALESCE(v_actor_nombre, 'Usuario')) RETURNING id INTO v_id;
INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, descripcion, actor_id, actor_nombre)
VALUES (p_incidencia_id, 'anotacion', btrim(p_contenido), v_actor_id, COALESCE(v_actor_nombre, 'Usuario'));
RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_registrar_foto(p_incidencia_id uuid, p_storage_path text, p_nombre_archivo text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
v_actor_id uuid := auth.uid();
v_actor_nombre text;
v_id uuid;
BEGIN
IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
IF p_storage_path IS NULL OR p_storage_path NOT LIKE 'mantenimiento/%' THEN RAISE EXCEPTION 'PHOTO_PATH_INVALID'; END IF;
IF NOT EXISTS (
SELECT 1 FROM mantenimiento_incidencias mi
WHERE mi.id = p_incidencia_id
AND (
  mi.creado_por_id = v_actor_id
  OR crm_es_gestor()
  OR mi.asignado_a_id = v_actor_id
  OR (
    NOT mantenimiento_es_tecnico()
    AND EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = mi.centro_id)
  )
)
) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
INSERT INTO mantenimiento_incidencia_fotos (incidencia_id, storage_path, nombre_archivo, subido_por_id, subido_por_nombre)
VALUES (p_incidencia_id, p_storage_path, left(btrim(coalesce(p_nombre_archivo, 'foto')), 255), v_actor_id, COALESCE(v_actor_nombre, 'Usuario'))
RETURNING id INTO v_id;
RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_tecnicos() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_agregar_anotacion(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_registrar_foto(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_asignar_incidencia(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_tecnicos() TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_agregar_anotacion(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_registrar_foto(uuid, text, text) TO authenticated;