/*
# Confirmación masiva de tomas de medicación con PIN (CRM principal)

## 1. Objetivo
- El botón "Confirmar selección" del modal "Revisar todas las medicaciones"
  de la pestaña Tratamientos del panel CRM pasa a validar el PIN en servidor.
- Vale cualquier PIN activo de la intranet (no tiene que ser el del usuario de
  la sesión), igual que en la derivación a urgencias.
- La confirmación queda registrada en los logs del CRM principal
  (`audit_logs`), visibles en la pestaña Logs.

## 2. Nueva función
- `crm_confirmar_tomas_masivas(p_fecha, p_medicacion_ids, p_tomadas, p_motivos, p_pin)`:
  - Exige sesión iniciada (AUTH_REQUIRED).
  - Valida el PIN con `validate_vehicle_pin` (cualquier PIN activo);
    si no es válido o no está activo devuelve PIN_INCORRECTO.
  - Valida que las tres listas tengan la misma longitud y que cada "No"
    lleve su motivo (MOTIVO_REQUERIDO).
  - Hace upsert en `crm_tratamiento_tomas` con `registrado_por` /
    `registrado_por_nombre` del titular del PIN (nunca del cliente).
  - Inserta un evento `tratamiento_tomas_confirmadas` en `audit_logs`
    con residente, fecha, autor y detalle de la confirmación.
  - Todo es atómico: si algo falla no se guarda ninguna toma.

## 3. Seguridad
- `SECURITY DEFINER` con `search_path` fijo.
- El actor se deriva del PIN validado en servidor, nunca de parámetros.
- `get_crm_residente_logs()` pasa a incluir el evento nuevo.
- EXECUTE revocado para `public`/`anon` y concedido solo a `authenticated`.
*/

CREATE OR REPLACE FUNCTION public.crm_confirmar_tomas_masivas(
  p_fecha date,
  p_medicacion_ids uuid[],
  p_tomadas boolean[],
  p_motivos text[],
  p_pin text
)
RETURNS TABLE (out_guardadas integer, out_autorizado_por text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_pin_id uuid;
  v_pin_nombre text;
  v_pin_email text;
  v_total integer;
  v_i integer;
  v_mid uuid;
  v_tomada boolean;
  v_motivo text;
  v_us_id uuid;
  v_residente text;
  v_si integer := 0;
  v_no integer := 0;
  v_nombres text[] := ARRAY[]::text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF p_pin IS NULL OR length(btrim(p_pin)) = 0 THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  SELECT v.id, v.nombre
  INTO v_pin_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(p_pin)) v;

  IF v_pin_id IS NULL THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  SELECT up.email INTO v_pin_email
  FROM public.user_profiles up
  WHERE up.id = v_pin_id;

  v_total := COALESCE(array_length(p_medicacion_ids, 1), 0);
  IF v_total = 0
    OR COALESCE(array_length(p_tomadas, 1), 0) <> v_total
    OR COALESCE(array_length(p_motivos, 1), 0) <> v_total THEN
    RAISE EXCEPTION 'DATOS_INVALIDOS';
  END IF;

  FOR v_i IN 1..v_total LOOP
    v_mid := p_medicacion_ids[v_i];
    v_tomada := p_tomadas[v_i];
    v_motivo := COALESCE(btrim(COALESCE(p_motivos[v_i], '')), '');

    IF NOT v_tomada AND v_motivo = '' THEN
      RAISE EXCEPTION 'MOTIVO_REQUERIDO';
    END IF;

    SELECT us.id, (us.nombre || ' ' || COALESCE(us.apellidos, ''))::text
    INTO v_us_id, v_residente
    FROM public.crm_tratamiento_medicaciones m
    JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
    JOIN public.usuarios_servicios us ON us.id = t.usuario_servicio_id
    WHERE m.id = v_mid;

    IF v_us_id IS NULL THEN
      RAISE EXCEPTION 'MEDICACION_INVALIDA';
    END IF;

    INSERT INTO public.crm_tratamiento_tomas
      (medicacion_id, fecha, tomada, anotacion, registrado_por, registrado_por_nombre, updated_at)
    VALUES
      (v_mid, p_fecha, v_tomada, CASE WHEN v_tomada THEN '' ELSE v_motivo END, v_pin_id, v_pin_nombre, now())
    ON CONFLICT (medicacion_id, fecha) DO UPDATE
    SET tomada = excluded.tomada,
        anotacion = excluded.anotacion,
        registrado_por = excluded.registrado_por,
        registrado_por_nombre = excluded.registrado_por_nombre,
        updated_at = now();

    v_nombres := v_nombres || COALESCE(v_motivo, '');
    IF v_tomada THEN v_si := v_si + 1; ELSE v_no := v_no + 1; END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    evento, descripcion, autor_id, autor_nombre, autor_email,
    entidad, entidad_id, metadata
  ) VALUES (
    'tratamiento_tomas_confirmadas',
    format('Confirmación de medicaciones (%s sí, %s no) mediante PIN de intranet', v_si, v_no),
    auth.uid(),
    v_pin_nombre,
    COALESCE(v_pin_email, ''),
    'usuarios_servicios',
    v_us_id::text,
    jsonb_build_object(
      'residente_nombre', COALESCE(v_residente, ''),
      'fecha', p_fecha,
      'total', v_total,
      'tomadas_si', v_si,
      'tomadas_no', v_no
    )
  );

  RETURN QUERY SELECT v_total, v_pin_nombre;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_confirmar_tomas_masivas(date, uuid[], boolean[], text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_confirmar_tomas_masivas(date, uuid[], boolean[], text[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_crm_residente_logs()
RETURNS TABLE (
  id uuid,
  evento text,
  descripcion text,
  autor_nombre text,
  autor_email text,
  entidad_id text,
  metadata jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.activo = true
      AND (
        up.role = 'admin'
        OR up.roles && ARRAY['admin']::text[]
      )
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  RETURN QUERY
  SELECT l.id, l.evento, l.descripcion, l.autor_nombre, l.autor_email,
    l.entidad_id, l.metadata, l.created_at
  FROM public.audit_logs l
  WHERE l.entidad = 'usuarios_servicios'
    AND l.evento IN ('residente_deleted', 'residente_restored', 'residente_status_changed', 'tratamiento_tomas_confirmadas')
  ORDER BY l.created_at DESC
  LIMIT 500;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_crm_residente_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_residente_logs() TO authenticated;
