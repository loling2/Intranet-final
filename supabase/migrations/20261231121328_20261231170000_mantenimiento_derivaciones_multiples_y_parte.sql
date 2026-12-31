/*
# Derivaciones múltiples y parte de trabajo editable en Mantenimiento

1. Objetivo
- Separar la incidencia inicial del centro del parte de trabajo que completa el trabajador derivado.
- Permitir derivar una misma incidencia a varias personas del centro de trabajo Mantenimiento.
- Permitir guardar el parte de trabajo varias veces antes de finalizar la incidencia.
- Impedir que una incidencia pase a En proceso o Finalizada si todavía no tiene ninguna derivación.

2. Nuevas tablas y columnas
- `mantenimiento_incidencia_asignaciones`: una fila por persona derivada, con la incidencia, destinatario, persona que deriva y fecha.
- `mantenimiento_incidencia_historial.tipo`: acepta también `parte` para registrar guardados del parte.
- No se eliminan ni cambian las columnas antiguas `asignado_a_*`; se mantienen para compatibilidad y muestran la última derivación realizada.

3. Funciones modificadas o nuevas
- `mantenimiento_asignar_incidencia(uuid, uuid)`: conserva la firma existente y deriva a una persona mediante la nueva relación.
- `mantenimiento_asignar_incidencias(uuid, uuid[])`: permite guardar varias derivaciones de forma atómica.
- `mantenimiento_cambiar_estado(uuid, text, text, text)`: exige al menos una persona derivada para `en_proceso` y `resuelta`, y mantiene la validación de PIN al finalizar.
- `mantenimiento_guardar_parte(uuid, jsonb)`: guarda el parte estructurado varias veces, validando autorización, formato y tamaño en servidor.
- `mantenimiento_tecnicos()`: mantiene como destinatarios las personas activas cuyo centro de trabajo es Mantenimiento.

4. Seguridad
- La nueva tabla tiene RLS habilitado, lectura limitada al alcance de la incidencia y escrituras directas bloqueadas.
- Las derivaciones, los cambios de estado y el parte se modifican únicamente mediante funciones SECURITY DEFINER.
- Las funciones usan `auth.uid()` para identificar al usuario real y conservan los permisos solo para `authenticated`.
- Los trabajadores pueden consultar y editar el parte únicamente de incidencias que les hayan sido derivadas; los gestores mantienen acceso de gestión.

5. Compatibilidad y datos
- Las incidencias antiguas conservan sus datos y sus columnas de compatibilidad.
- Las derivaciones antiguas que solo estén en `asignado_a_id` siguen siendo válidas para autorizar acciones y para el requisito de derivación.
- La migración no borra incidencias, asignaciones, fotos, anotaciones ni historial.
*/

CREATE TABLE IF NOT EXISTS public.mantenimiento_incidencia_asignaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incidencia_id uuid NOT NULL REFERENCES public.mantenimiento_incidencias(id) ON DELETE CASCADE,
  asignado_a_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asignado_a_nombre text NOT NULL,
  asignado_por_id uuid NOT NULL DEFAULT auth.uid(),
  asignado_por_nombre text NOT NULL,
  asignado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (incidencia_id, asignado_a_id)
);

CREATE INDEX IF NOT EXISTS mantenimiento_asignaciones_incidencia_idx
  ON public.mantenimiento_incidencia_asignaciones (incidencia_id, asignado_en DESC);
CREATE INDEX IF NOT EXISTS mantenimiento_asignaciones_usuario_idx
  ON public.mantenimiento_incidencia_asignaciones (asignado_a_id, asignado_en DESC);

ALTER TABLE public.mantenimiento_incidencia_historial
  DROP CONSTRAINT IF EXISTS mantenimiento_incidencia_historial_tipo_check;
ALTER TABLE public.mantenimiento_incidencia_historial
  ADD CONSTRAINT mantenimiento_incidencia_historial_tipo_check
  CHECK (tipo IN ('creacion', 'estado', 'asignacion', 'anotacion', 'parte'));

ALTER TABLE public.mantenimiento_incidencia_asignaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mantenimiento_incidencia_asignaciones FROM anon, authenticated;
GRANT SELECT ON public.mantenimiento_incidencia_asignaciones TO authenticated;

DROP POLICY IF EXISTS "mantenimiento_asignaciones_select_scope" ON public.mantenimiento_incidencia_asignaciones;
CREATE POLICY "mantenimiento_asignaciones_select_scope"
ON public.mantenimiento_incidencia_asignaciones FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_asignaciones.incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR crm_es_gestor()
        OR mantenimiento_incidencia_asignaciones.asignado_a_id = auth.uid()
        OR (
          NOT mantenimiento_es_tecnico()
          AND EXISTS (
            SELECT 1 FROM public.crm_usuario_centros ucc
            WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id
          )
        )
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_asignaciones_insert_denied" ON public.mantenimiento_incidencia_asignaciones;
CREATE POLICY "mantenimiento_asignaciones_insert_denied" ON public.mantenimiento_incidencia_asignaciones FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_asignaciones_update_denied" ON public.mantenimiento_incidencia_asignaciones;
CREATE POLICY "mantenimiento_asignaciones_update_denied" ON public.mantenimiento_incidencia_asignaciones FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_asignaciones_delete_denied" ON public.mantenimiento_incidencia_asignaciones;
CREATE POLICY "mantenimiento_asignaciones_delete_denied" ON public.mantenimiento_incidencia_asignaciones FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "mantenimiento_incidencias_select_scope" ON public.mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_select_scope"
ON public.mantenimiento_incidencias FOR SELECT TO authenticated
USING (
  creado_por_id = auth.uid()
  OR crm_es_gestor()
  OR asignado_a_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.mantenimiento_incidencia_asignaciones mia
    WHERE mia.incidencia_id = mantenimiento_incidencias.id AND mia.asignado_a_id = auth.uid()
  )
  OR (
    NOT mantenimiento_es_tecnico()
    AND EXISTS (
      SELECT 1 FROM public.crm_usuario_centros ucc
      WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mantenimiento_incidencias.centro_id
    )
  )
);

DROP POLICY IF EXISTS "mantenimiento_fotos_select_scope" ON public.mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_select_scope"
ON public.mantenimiento_incidencia_fotos FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_fotos.incidencia_id
      AND (
        mi.creado_por_id = auth.uid() OR crm_es_gestor() OR mi.asignado_a_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = mi.id AND mia.asignado_a_id = auth.uid())
        OR (NOT mantenimiento_es_tecnico() AND EXISTS (SELECT 1 FROM public.crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id))
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_notas_select_scope" ON public.mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_select_scope"
ON public.mantenimiento_incidencia_notas FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_notas.incidencia_id
      AND (
        mi.creado_por_id = auth.uid() OR crm_es_gestor() OR mi.asignado_a_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = mi.id AND mia.asignado_a_id = auth.uid())
        OR (NOT mantenimiento_es_tecnico() AND EXISTS (SELECT 1 FROM public.crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id))
      )
  )
);

DROP POLICY IF EXISTS "mantenimiento_historial_select_scope" ON public.mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_select_scope"
ON public.mantenimiento_incidencia_historial FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.mantenimiento_incidencias mi
    WHERE mi.id = mantenimiento_incidencia_historial.incidencia_id
      AND (
        mi.creado_por_id = auth.uid() OR crm_es_gestor() OR mi.asignado_a_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = mi.id AND mia.asignado_a_id = auth.uid())
        OR (NOT mantenimiento_es_tecnico() AND EXISTS (SELECT 1 FROM public.crm_usuario_centros ucc WHERE ucc.user_id = auth.uid() AND ucc.centro_id = mi.centro_id))
      )
  )
);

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
  v_inserted boolean;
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
    v_inserted := false;
    INSERT INTO mantenimiento_incidencia_asignaciones (incidencia_id, asignado_a_id, asignado_a_nombre, asignado_por_id, asignado_por_nombre)
    VALUES (p_incidencia_id, v_destino_id, v_destino_nombre, v_actor_id, COALESCE(v_actor_nombre, 'Usuario'))
    ON CONFLICT (incidencia_id, asignado_a_id) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted THEN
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

CREATE OR REPLACE FUNCTION public.mantenimiento_asignar_incidencia(p_incidencia_id uuid, p_asignado_a uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.mantenimiento_asignar_incidencias(p_incidencia_id, ARRAY[p_asignado_a]::uuid[]);
$$;

CREATE OR REPLACE FUNCTION public.mantenimiento_cambiar_estado(p_incidencia_id uuid, p_estado text, p_pin text DEFAULT NULL, p_resolucion text DEFAULT NULL)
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
  v_resolucion text;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_estado NOT IN ('pendiente', 'en_proceso', 'resuelta') THEN RAISE EXCEPTION 'STATE_INVALID'; END IF;
  SELECT estado, centro_id INTO v_anterior, v_centro_id FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
  IF v_anterior IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
  IF NOT (
    crm_es_gestor()
    OR (NOT mantenimiento_es_tecnico() AND EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = v_centro_id))
    OR EXISTS (SELECT 1 FROM mantenimiento_incidencias mi WHERE mi.id = p_incidencia_id AND mi.asignado_a_id = v_actor_id)
    OR EXISTS (SELECT 1 FROM mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = p_incidencia_id AND mia.asignado_a_id = v_actor_id)
  ) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF v_anterior = p_estado THEN RETURN; END IF;
  IF p_estado IN ('en_proceso', 'resuelta') AND NOT (
    EXISTS (SELECT 1 FROM mantenimiento_incidencias mi WHERE mi.id = p_incidencia_id AND mi.asignado_a_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = p_incidencia_id)
  ) THEN RAISE EXCEPTION 'ASSIGNMENT_REQUIRED'; END IF;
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
  VALUES (p_incidencia_id, 'estado', v_anterior, p_estado,
    CASE WHEN p_estado = 'resuelta' AND v_resolucion IS NOT NULL THEN 'Finalizada: ' || v_resolucion ELSE 'Cambio de estado' END,
    v_actor_id, COALESCE(v_actor_nombre, 'Usuario'), v_pin_id, btrim(v_pin_nombre));
END;
$$;

CREATE OR REPLACE FUNCTION public.mantenimiento_guardar_parte(p_incidencia_id uuid, p_parte_datos jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_centro_id uuid;
  v_parte_datos jsonb := COALESCE(p_parte_datos, '{}'::jsonb);
  v_actor_nombre text;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF jsonb_typeof(v_parte_datos) <> 'object' THEN RAISE EXCEPTION 'PART_DATA_INVALID'; END IF;
  IF octet_length(v_parte_datos::text) > 100000 THEN RAISE EXCEPTION 'PART_DATA_TOO_LARGE'; END IF;
  SELECT centro_id INTO v_centro_id FROM mantenimiento_incidencias WHERE id = p_incidencia_id;
  IF v_centro_id IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
  IF NOT (
    crm_es_gestor()
    OR EXISTS (SELECT 1 FROM mantenimiento_incidencias mi WHERE mi.id = p_incidencia_id AND mi.asignado_a_id = v_actor_id)
    OR EXISTS (SELECT 1 FROM mantenimiento_incidencia_asignaciones mia WHERE mia.incidencia_id = p_incidencia_id AND mia.asignado_a_id = v_actor_id)
  ) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre FROM user_profiles up WHERE up.id = v_actor_id;
  UPDATE mantenimiento_incidencias SET parte_datos = v_parte_datos, updated_at = now() WHERE id = p_incidencia_id;
  INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, descripcion, actor_id, actor_nombre)
  VALUES (p_incidencia_id, 'parte', 'Parte de trabajo guardado', v_actor_id, COALESCE(v_actor_nombre, 'Usuario'));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencias(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencia(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mantenimiento_cambiar_estado(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mantenimiento_guardar_parte(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencias(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mantenimiento_asignar_incidencia(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mantenimiento_cambiar_estado(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mantenimiento_guardar_parte(uuid, jsonb) TO authenticated;
