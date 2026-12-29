/*
# Allow rescheduling sessions through any linked participant

1. Modified Functions
- `crm_reagendar_sesion_con_pin`: keeps the authenticated-user and active-PIN checks, and now authorizes a non-manager when the session is linked to any resident visible to that user through `crm_sesiones_participantes`, including group sessions.

2. Security
- No direct table permissions are widened.
- The function remains `SECURITY DEFINER` with a fixed `search_path` and authenticated-only execution.
- Manager access remains unchanged.

3. Important Notes
- This only corrects authorization for existing group sessions; it does not alter session data or the rescheduling history.
*/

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
    SELECT 1
    FROM public.get_my_crm_pacientes() resident
    WHERE resident.id = v_sesion.usuario_servicio_id
       OR EXISTS (
         SELECT 1
         FROM public.crm_sesiones_participantes participant
         WHERE participant.sesion_id = v_sesion.id
           AND participant.usuario_servicio_id = resident.id
       )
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

REVOKE EXECUTE ON FUNCTION public.crm_reagendar_sesion_con_pin(uuid, date, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_reagendar_sesion_con_pin(uuid, date, text, text, text, text) TO authenticated;
