/*
# Secure professional sessions with participants and rescheduling

1. New Tables
- `crm_sesiones_participantes`: links one session to every selected resident, so group sessions can be found from each participant's resident file.
- `crm_sesiones_reagendamientos`: immutable history of each date/time change, including the previous values, new values, reason, and the person identified by the confirming PIN.

2. Modified Tables
- `crm_sesiones`: direct browser inserts and updates are removed from the authenticated role. Existing reads and administrator deletes remain available. Session creation and rescheduling now happen through server-side functions that validate the caller and PIN.

3. Security
- Both new tables use row-level security and authenticated read access only.
- Direct writes to the new tables are denied; only the security-definer functions can write them.
- `crm_crear_sesion_con_pin` validates the active PIN, validates the selected residents and hours, records the PIN holder, creates the session, and creates participant links atomically.
- `crm_reagendar_sesion_con_pin` validates the active PIN, locks the session, updates its date/time, and records the old and new values plus the reason atomically.
- Security-definer functions use a fixed `search_path` and are executable only by authenticated users.

4. Important Notes
- Existing sessions are preserved. The legacy `usuario_servicio_id` remains supported for individual sessions.
- Empty hours remain allowed for older workflows, while any provided hour must use the `HH:MM` format.
- A session must have at least one visible resident participant, and a rescheduling reason is required.
*/

CREATE TABLE IF NOT EXISTS public.crm_sesiones_participantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sesion_id uuid NOT NULL REFERENCES public.crm_sesiones(id) ON DELETE CASCADE,
  usuario_servicio_id uuid NOT NULL REFERENCES public.usuarios_servicios(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sesion_id, usuario_servicio_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_sesiones_participantes_sesion
  ON public.crm_sesiones_participantes(sesion_id);
CREATE INDEX IF NOT EXISTS idx_crm_sesiones_participantes_usuario
  ON public.crm_sesiones_participantes(usuario_servicio_id);

ALTER TABLE public.crm_sesiones_participantes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.crm_sesiones_participantes TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.crm_sesiones_participantes FROM anon, authenticated;

DROP POLICY IF EXISTS "crm_sesiones_participantes_select" ON public.crm_sesiones_participantes;
CREATE POLICY "crm_sesiones_participantes_select"
ON public.crm_sesiones_participantes FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.crm_sesiones s WHERE s.id = crm_sesiones_participantes.sesion_id
));
DROP POLICY IF EXISTS "crm_sesiones_participantes_insert" ON public.crm_sesiones_participantes;
CREATE POLICY "crm_sesiones_participantes_insert"
ON public.crm_sesiones_participantes FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "crm_sesiones_participantes_update" ON public.crm_sesiones_participantes;
CREATE POLICY "crm_sesiones_participantes_update"
ON public.crm_sesiones_participantes FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "crm_sesiones_participantes_delete" ON public.crm_sesiones_participantes;
CREATE POLICY "crm_sesiones_participantes_delete"
ON public.crm_sesiones_participantes FOR DELETE TO authenticated USING (false);

CREATE TABLE IF NOT EXISTS public.crm_sesiones_reagendamientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sesion_id uuid NOT NULL REFERENCES public.crm_sesiones(id) ON DELETE CASCADE,
  fecha_anterior date NOT NULL,
  hora_inicio_anterior text NOT NULL DEFAULT '',
  hora_fin_anterior text NOT NULL DEFAULT '',
  fecha_nueva date NOT NULL,
  hora_inicio_nueva text NOT NULL DEFAULT '',
  hora_fin_nueva text NOT NULL DEFAULT '',
  motivo text NOT NULL,
  pin_usuario_id uuid,
  pin_usuario_nombre text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_sesiones_reagendamientos_sesion_fecha
  ON public.crm_sesiones_reagendamientos(sesion_id, created_at DESC);

ALTER TABLE public.crm_sesiones_reagendamientos ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.crm_sesiones_reagendamientos TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.crm_sesiones_reagendamientos FROM anon, authenticated;

DROP POLICY IF EXISTS "crm_sesiones_reagendamientos_select" ON public.crm_sesiones_reagendamientos;
CREATE POLICY "crm_sesiones_reagendamientos_select"
ON public.crm_sesiones_reagendamientos FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.crm_sesiones s WHERE s.id = crm_sesiones_reagendamientos.sesion_id
));
DROP POLICY IF EXISTS "crm_sesiones_reagendamientos_insert" ON public.crm_sesiones_reagendamientos;
CREATE POLICY "crm_sesiones_reagendamientos_insert"
ON public.crm_sesiones_reagendamientos FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "crm_sesiones_reagendamientos_update" ON public.crm_sesiones_reagendamientos;
CREATE POLICY "crm_sesiones_reagendamientos_update"
ON public.crm_sesiones_reagendamientos FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "crm_sesiones_reagendamientos_delete" ON public.crm_sesiones_reagendamientos;
CREATE POLICY "crm_sesiones_reagendamientos_delete"
ON public.crm_sesiones_reagendamientos FOR DELETE TO authenticated USING (false);

REVOKE INSERT, UPDATE ON public.crm_sesiones FROM anon, authenticated;
GRANT SELECT, DELETE ON public.crm_sesiones TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_crear_sesion_con_pin(
  p_tipo text,
  p_usuario_servicio_id uuid,
  p_participante_ids uuid[],
  p_tipo_profesional text,
  p_fecha date,
  p_hora_inicio text,
  p_hora_fin text,
  p_descripcion text,
  p_objetivos text,
  p_resultados text,
  p_pin text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pin_id uuid;
  v_pin_nombre text;
  v_sesion_id uuid;
  v_participante_ids uuid[];
  v_participante_nombre text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN RAISE EXCEPTION 'PIN_REQUIRED'; END IF;
  SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(p_pin)) vp LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;

  IF p_tipo NOT IN ('individual', 'grupal') THEN RAISE EXCEPTION 'INVALID_TYPE'; END IF;
  IF p_tipo_profesional IS NULL OR btrim(p_tipo_profesional) = '' THEN RAISE EXCEPTION 'PROFESSIONAL_REQUIRED'; END IF;
  IF p_fecha IS NULL THEN RAISE EXCEPTION 'DATE_REQUIRED'; END IF;
  IF p_descripcion IS NULL OR btrim(p_descripcion) = '' THEN RAISE EXCEPTION 'DESCRIPTION_REQUIRED'; END IF;
  IF coalesce(p_hora_inicio, '') <> '' AND coalesce(p_hora_inicio, '') !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'INVALID_TIME'; END IF;
  IF coalesce(p_hora_fin, '') <> '' AND coalesce(p_hora_fin, '') !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'INVALID_TIME'; END IF;
  IF coalesce(p_hora_inicio, '') <> '' AND coalesce(p_hora_fin, '') <> '' AND p_hora_fin::time < p_hora_inicio::time THEN RAISE EXCEPTION 'INVALID_TIME_RANGE'; END IF;

  IF p_tipo = 'individual' THEN
    IF p_usuario_servicio_id IS NULL THEN RAISE EXCEPTION 'PARTICIPANT_REQUIRED'; END IF;
    v_participante_ids := ARRAY[p_usuario_servicio_id];
  ELSE
    SELECT coalesce(array_agg(DISTINCT participant_id), ARRAY[]::uuid[]) INTO v_participante_ids
    FROM unnest(coalesce(p_participante_ids, ARRAY[]::uuid[])) AS participant_id;
    IF coalesce(array_length(v_participante_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'PARTICIPANT_REQUIRED'; END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(v_participante_ids) AS participant_id
    WHERE NOT EXISTS (
      SELECT 1 FROM public.get_my_crm_pacientes() resident WHERE resident.id = participant_id
    )
  ) THEN RAISE EXCEPTION 'PARTICIPANT_NOT_AUTHORIZED'; END IF;

  SELECT string_agg(trim(concat(us.nombre, ' ', coalesce(us.apellidos, ''))), ', ' ORDER BY us.nombre, us.apellidos)
  INTO v_participante_nombre
  FROM public.usuarios_servicios us
  WHERE us.id = ANY(v_participante_ids);

  INSERT INTO public.crm_sesiones (
    tipo, usuario_servicio_id, tipo_profesional, fecha, hora_inicio, hora_fin,
    descripcion, objetivos, resultados, participante_nombre, autor_id, autor_nombre
  ) VALUES (
    p_tipo,
    CASE WHEN p_tipo = 'individual' THEN p_usuario_servicio_id ELSE NULL END,
    p_tipo_profesional,
    p_fecha,
    coalesce(p_hora_inicio, ''),
    coalesce(p_hora_fin, ''),
    btrim(p_descripcion),
    coalesce(btrim(p_objetivos), ''),
    coalesce(btrim(p_resultados), ''),
    coalesce(v_participante_nombre, ''),
    v_pin_id,
    coalesce(v_pin_nombre, '')
  ) RETURNING id INTO v_sesion_id;

  INSERT INTO public.crm_sesiones_participantes (sesion_id, usuario_servicio_id)
  SELECT v_sesion_id, participant_id FROM unnest(v_participante_ids) AS participant_id;

  RETURN v_sesion_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_reagendar_sesion_con_pin(
  p_sesion_id uuid,
  p_fecha_nueva date,
  p_hora_inicio_nueva text,
  p_hora_fin_nueva text,
  p_motivo text,
  p_pin text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pin_id uuid;
  v_pin_nombre text;
  v_sesion public.crm_sesiones%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN RAISE EXCEPTION 'PIN_REQUIRED'; END IF;
  SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(p_pin)) vp LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;
  IF p_motivo IS NULL OR btrim(p_motivo) = '' THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  IF p_fecha_nueva IS NULL THEN RAISE EXCEPTION 'DATE_REQUIRED'; END IF;
  IF coalesce(p_hora_inicio_nueva, '') <> '' AND coalesce(p_hora_inicio_nueva, '') !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'INVALID_TIME'; END IF;
  IF coalesce(p_hora_fin_nueva, '') <> '' AND coalesce(p_hora_fin_nueva, '') !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'INVALID_TIME'; END IF;
  IF coalesce(p_hora_inicio_nueva, '') <> '' AND coalesce(p_hora_fin_nueva, '') <> '' AND p_hora_fin_nueva::time < p_hora_inicio_nueva::time THEN RAISE EXCEPTION 'INVALID_TIME_RANGE'; END IF;

  SELECT * INTO v_sesion FROM public.crm_sesiones WHERE id = p_sesion_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_NOT_FOUND'; END IF;
  IF NOT public.crm_es_gestor() AND NOT EXISTS (
    SELECT 1 FROM public.get_my_crm_pacientes() resident WHERE resident.id = v_sesion.usuario_servicio_id
  ) THEN RAISE EXCEPTION 'SESSION_NOT_AUTHORIZED'; END IF;

  INSERT INTO public.crm_sesiones_reagendamientos (
    sesion_id, fecha_anterior, hora_inicio_anterior, hora_fin_anterior,
    fecha_nueva, hora_inicio_nueva, hora_fin_nueva, motivo,
    pin_usuario_id, pin_usuario_nombre
  ) VALUES (
    v_sesion.id, v_sesion.fecha, coalesce(v_sesion.hora_inicio, ''), coalesce(v_sesion.hora_fin, ''),
    p_fecha_nueva, coalesce(p_hora_inicio_nueva, ''), coalesce(p_hora_fin_nueva, ''), btrim(p_motivo),
    v_pin_id, coalesce(v_pin_nombre, '')
  );

  UPDATE public.crm_sesiones
  SET fecha = p_fecha_nueva,
      hora_inicio = coalesce(p_hora_inicio_nueva, ''),
      hora_fin = coalesce(p_hora_fin_nueva, ''),
      updated_at = now()
  WHERE id = p_sesion_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_sesion_con_pin(text, uuid, uuid[], text, date, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_sesion_con_pin(text, uuid, uuid[], text, date, text, text, text, text, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_reagendar_sesion_con_pin(uuid, date, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_reagendar_sesion_con_pin(uuid, date, text, text, text, text) TO authenticated;
