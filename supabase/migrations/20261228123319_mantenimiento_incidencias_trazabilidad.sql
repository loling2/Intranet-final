/*
# Incidencias de mantenimiento con PIN, fotos y trazabilidad

1. Objetivo
- Añadir un circuito separado para incidencias de mantenimiento creadas desde el CRM.
- Mantener intactas las incidencias de residentes existentes.
- Registrar número visible, centro, persona que crea, cambios de estado, anotaciones,
  fotografías y persona/PIN que confirma la resolución.

2. Nuevas tablas
- `mantenimiento_incidencias`: incidencia principal, con número generado como
  YYYYMMDD + secuencia, descripción, centro, creador, estado y resolución.
- `mantenimiento_incidencia_historial`: auditoría inmutable de creación, cambios de
  estado y anotaciones, incluyendo actor y titular del PIN cuando corresponde.
- `mantenimiento_incidencia_notas`: mensajes de seguimiento asociados a una incidencia.
- `mantenimiento_incidencia_fotos`: rutas de fotografías almacenadas en el bucket
  existente `incidencias-fotos`.

3. Seguridad
- Todas las tablas nuevas tienen RLS habilitado.
- La lectura queda limitada a gestores, al creador y a usuarios con el centro asignado.
- Las inserciones y cambios sensibles se realizan mediante funciones SECURITY DEFINER,
  que derivan el usuario de `auth.uid()` y validan el PIN en servidor.
- La resolución exige PIN activo y guarda el titular del PIN.
- No se conceden permisos de escritura directa sobre incidencias, historial o notas.

4. Estados
- `pendiente`: recién creada.
- `en_proceso`: atendida por Mantenimiento.
- `resuelta`: finalizada y confirmada con PIN.

5. Compatibilidad
- Migración idempotente y no destructiva.
- Las incidencias `crm_incidencias` de residentes no se modifican.
*/

CREATE SEQUENCE IF NOT EXISTS mantenimiento_incidencias_numero_seq;

CREATE TABLE IF NOT EXISTS mantenimiento_incidencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero text NOT NULL UNIQUE DEFAULT (
    to_char(current_date, 'YYYYMMDD') || lpad(nextval('mantenimiento_incidencias_numero_seq')::text, 5, '0')
  ),
  centro_id uuid NOT NULL REFERENCES centros(id),
  descripcion text NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'en_proceso', 'resuelta')),
  creado_por_id uuid NOT NULL DEFAULT auth.uid(),
  creado_por_nombre text NOT NULL,
  creado_con_pin_id uuid,
  creado_con_pin_nombre text,
  resuelto_por_id uuid,
  resuelto_por_nombre text,
  resuelto_con_pin_id uuid,
  resuelto_con_pin_nombre text,
  fecha_resolucion timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mantenimiento_incidencia_historial (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incidencia_id uuid NOT NULL REFERENCES mantenimiento_incidencias(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('creacion', 'estado', 'anotacion')),
  estado_anterior text,
  estado_nuevo text,
  descripcion text NOT NULL,
  actor_id uuid NOT NULL DEFAULT auth.uid(),
  actor_nombre text NOT NULL,
  pin_id uuid,
  pin_nombre text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mantenimiento_incidencia_notas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incidencia_id uuid NOT NULL REFERENCES mantenimiento_incidencias(id) ON DELETE CASCADE,
  contenido text NOT NULL,
  autor_id uuid NOT NULL DEFAULT auth.uid(),
  autor_nombre text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mantenimiento_incidencia_fotos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incidencia_id uuid NOT NULL REFERENCES mantenimiento_incidencias(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  nombre_archivo text NOT NULL,
  subido_por_id uuid NOT NULL DEFAULT auth.uid(),
  subido_por_nombre text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mantenimiento_incidencias_centro_idx ON mantenimiento_incidencias(centro_id);
CREATE INDEX IF NOT EXISTS mantenimiento_incidencias_estado_idx ON mantenimiento_incidencias(estado);
CREATE INDEX IF NOT EXISTS mantenimiento_incidencias_fecha_idx ON mantenimiento_incidencias(created_at DESC);
CREATE INDEX IF NOT EXISTS mantenimiento_historial_incidencia_idx ON mantenimiento_incidencia_historial(incidencia_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mantenimiento_notas_incidencia_idx ON mantenimiento_incidencia_notas(incidencia_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mantenimiento_fotos_incidencia_idx ON mantenimiento_incidencia_fotos(incidencia_id, created_at);

ALTER TABLE mantenimiento_incidencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_incidencia_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_incidencia_notas ENABLE ROW LEVEL SECURITY;
ALTER TABLE mantenimiento_incidencia_fotos ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON mantenimiento_incidencias TO authenticated;
GRANT SELECT ON mantenimiento_incidencia_historial TO authenticated;
GRANT SELECT ON mantenimiento_incidencia_notas TO authenticated;
GRANT SELECT ON mantenimiento_incidencia_fotos TO authenticated;

DROP POLICY IF EXISTS "mantenimiento_incidencias_select_scope" ON mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_select_scope"
ON mantenimiento_incidencias FOR SELECT TO authenticated
USING (
  creado_por_id = auth.uid()
  OR crm_es_gestor()
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc
    WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mantenimiento_incidencias.centro_id
  )
);

DROP POLICY IF EXISTS "mantenimiento_historial_select_scope" ON mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_select_scope"
ON mantenimiento_incidencia_historial FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_historial.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id)
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_notas_select_scope" ON mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_select_scope"
ON mantenimiento_incidencia_notas FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_notas.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id)
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_fotos_select_scope" ON mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_select_scope"
ON mantenimiento_incidencia_fotos FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_fotos.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id)
      )
  )
);

CREATE OR REPLACE FUNCTION mantenimiento_crear_incidencia(
  p_centro_id uuid,
  p_descripcion text,
  p_pin text
)
RETURNS TABLE(incidencia_id uuid, numero text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_nombre text;
  v_pin_id uuid;
  v_pin_nombre text;
  v_id uuid;
  v_numero text;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_centro_id IS NULL THEN RAISE EXCEPTION 'CENTER_REQUIRED'; END IF;
  IF nullif(btrim(coalesce(p_descripcion, '')), '') IS NULL THEN RAISE EXCEPTION 'DESCRIPTION_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM centros c WHERE c.id = p_centro_id) THEN RAISE EXCEPTION 'CENTER_NOT_FOUND'; END IF;
  IF NOT (crm_es_gestor() OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = p_centro_id)) THEN
    RAISE EXCEPTION 'CENTER_NOT_AUTHORIZED';
  END IF;

  SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre
  FROM validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;

  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre
  FROM user_profiles up WHERE up.id = v_actor_id;
  v_actor_nombre := COALESCE(v_actor_nombre, 'Usuario');

  INSERT INTO mantenimiento_incidencias (centro_id, descripcion, creado_por_id, creado_por_nombre, creado_con_pin_id, creado_con_pin_nombre)
  VALUES (p_centro_id, btrim(p_descripcion), v_actor_id, v_actor_nombre, v_pin_id, btrim(v_pin_nombre))
  RETURNING id, mantenimiento_incidencias.numero INTO v_id, v_numero;

  INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, estado_nuevo, descripcion, actor_id, actor_nombre, pin_id, pin_nombre)
  VALUES (v_id, 'creacion', 'pendiente', 'Incidencia creada', v_actor_id, v_actor_nombre, v_pin_id, btrim(v_pin_nombre));

  RETURN QUERY SELECT v_id, v_numero;
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_registrar_foto(
  p_incidencia_id uuid,
  p_storage_path text,
  p_nombre_archivo text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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
      AND (mi.creado_por_id = v_actor_id OR crm_es_gestor() OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = mi.centro_id))
  ) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
  INSERT INTO mantenimiento_incidencia_fotos (incidencia_id, storage_path, nombre_archivo, subido_por_id, subido_por_nombre)
  VALUES (p_incidencia_id, p_storage_path, left(btrim(coalesce(p_nombre_archivo, 'foto')), 255), v_actor_id, COALESCE(v_actor_nombre, 'Usuario'))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION mantenimiento_cambiar_estado(
  p_incidencia_id uuid,
  p_estado text,
  p_pin text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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
  IF NOT (crm_es_gestor() OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = v_centro_id)) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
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

CREATE OR REPLACE FUNCTION mantenimiento_agregar_anotacion(
  p_incidencia_id uuid,
  p_contenido text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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
  IF NOT (crm_es_gestor() OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = v_centro_id)) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
  INSERT INTO mantenimiento_incidencia_notas (incidencia_id, contenido, autor_id, autor_nombre)
  VALUES (p_incidencia_id, btrim(p_contenido), v_actor_id, COALESCE(v_actor_nombre, 'Usuario')) RETURNING id INTO v_id;
  INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, descripcion, actor_id, actor_nombre)
  VALUES (p_incidencia_id, 'anotacion', btrim(p_contenido), v_actor_id, COALESCE(v_actor_nombre, 'Usuario'));
  RETURN v_id;
END;
$$;

REVOKE ALL ON mantenimiento_incidencias FROM anon, authenticated;
GRANT SELECT ON mantenimiento_incidencias TO authenticated;
REVOKE ALL ON mantenimiento_incidencia_historial FROM anon, authenticated;
GRANT SELECT ON mantenimiento_incidencia_historial TO authenticated;
REVOKE ALL ON mantenimiento_incidencia_notas FROM anon, authenticated;
GRANT SELECT ON mantenimiento_incidencia_notas TO authenticated;
REVOKE ALL ON mantenimiento_incidencia_fotos FROM anon, authenticated;
GRANT SELECT ON mantenimiento_incidencia_fotos TO authenticated;
REVOKE EXECUTE ON FUNCTION mantenimiento_crear_incidencia(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_registrar_foto(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION mantenimiento_agregar_anotacion(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_crear_incidencia(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_registrar_foto(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_cambiar_estado(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION mantenimiento_agregar_anotacion(uuid, text) TO authenticated;
