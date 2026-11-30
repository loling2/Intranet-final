/*
# QR de tratamientos: sesiones por PIN, códigos por medicación y registro trazable

1. Cambios
   - Nueva tabla `crm_tratamiento_qrs`: un código QR (token aleatorio estable) por
     medicación activa. El token se imprime en la hoja del turno y sirve para
     identificar la línea "residente + medicación" al escanearla.
   - Nueva tabla `crm_tratamiento_qr_sesiones`: sesión de trabajo abierta al validar
     el PIN en el acceso rápido. Permite escanear muchos QR seguidos sin volver a
     pedir el PIN y caduca a las 12 horas o al cerrarla.
   - Nueva tabla `crm_tratamiento_qr_lecturas`: histórico de cada escaneo (quién,
     cuándo, qué QR, tomada/no tomada, anotación) para trazabilidad completa.

2. Funciones (SECURITY DEFINER, search_path fijo, actor derivado del PIN/sesión,
   nunca de parámetros enviados por el cliente):
   - `asegurar_qr_tokens()`: crea el QR de las medicaciones que aún no tienen uno y
     devuelve los tokens de todas las medicaciones visibles para el usuario actual.
   - `iniciar_sesion_qr(p_pin)`: valida el PIN contra `user_profiles` y abre sesión.
   - `cerrar_sesion_qr(p_sesion_id)`: cierra la sesión indicada.
   - `registrar_toma_qr(p_sesion_id, p_token, p_tomada, p_anotacion)`: valida sesión
     y QR, registra/actualiza la toma del día en `crm_tratamiento_tomas` con el autor
     real y añade una fila de trazabilidad en `crm_tratamiento_qr_lecturas`.

3. Seguridad
   - RLS activado en las tres tablas nuevas.
   - `crm_tratamiento_qrs` y `crm_tratamiento_qr_lecturas`: solo lectura para
     usuarios autenticados y solo para medicaciones que el usuario puede ver según
     `get_crm_tratamiento_nivel`. Sin insert/update/delete por API.
   - `crm_tratamiento_qr_sesiones`: sin políticas (acceso únicamente vía funciones).
   - EXECUTE de las funciones revocado para `public`/`anon` y concedido solo a
     `authenticated`.
*/

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.crm_tratamiento_qrs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicacion_id uuid NOT NULL REFERENCES public.crm_tratamiento_medicaciones(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (medicacion_id)
);

CREATE TABLE IF NOT EXISTS public.crm_tratamiento_qr_sesiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_profile_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  cerrada boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_tratamiento_qr_lecturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_id uuid NOT NULL REFERENCES public.crm_tratamiento_qrs(id) ON DELETE CASCADE,
  medicacion_id uuid NOT NULL,
  fecha date NOT NULL,
  tomada boolean NOT NULL,
  anotacion text NOT NULL DEFAULT '',
  sesion_id uuid,
  registrado_por uuid,
  registrado_por_nombre text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_qr_lecturas_fecha ON public.crm_tratamiento_qr_lecturas (fecha);
CREATE INDEX IF NOT EXISTS idx_crm_qr_lecturas_sesion ON public.crm_tratamiento_qr_lecturas (sesion_id);

ALTER TABLE public.crm_tratamiento_qrs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tratamiento_qr_sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tratamiento_qr_lecturas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.crm_tratamiento_qrs TO authenticated;
GRANT SELECT ON public.crm_tratamiento_qr_lecturas TO authenticated;

DROP POLICY IF EXISTS "crm_qr_select_visibles" ON public.crm_tratamiento_qrs;
CREATE POLICY "crm_qr_select_visibles" ON public.crm_tratamiento_qrs FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.crm_tratamiento_medicaciones m
    JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
    WHERE m.id = crm_tratamiento_qrs.medicacion_id
      AND get_crm_tratamiento_nivel(t.usuario_servicio_id) IS NOT NULL
  )
);

DROP POLICY IF EXISTS "crm_qr_lecturas_select_visibles" ON public.crm_tratamiento_qr_lecturas;
CREATE POLICY "crm_qr_lecturas_select_visibles" ON public.crm_tratamiento_qr_lecturas FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.crm_tratamiento_medicaciones m
    JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
    WHERE m.id = crm_tratamiento_qr_lecturas.medicacion_id
      AND get_crm_tratamiento_nivel(t.usuario_servicio_id) IS NOT NULL
  )
);

CREATE OR REPLACE FUNCTION public.asegurar_qr_tokens()
RETURNS TABLE(out_medicacion_id uuid, out_token text)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  INSERT INTO public.crm_tratamiento_qrs (medicacion_id)
  SELECT m.id
  FROM public.crm_tratamiento_medicaciones m
  JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
  WHERE get_crm_tratamiento_nivel(t.usuario_servicio_id) IS NOT NULL
  ON CONFLICT (medicacion_id) DO NOTHING;

  SELECT q.medicacion_id, q.token
  FROM public.crm_tratamiento_qrs q
  JOIN public.crm_tratamiento_medicaciones m ON m.id = q.medicacion_id
  JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
  WHERE get_crm_tratamiento_nivel(t.usuario_servicio_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.iniciar_sesion_qr(p_pin text)
RETURNS TABLE(out_sesion_id uuid, out_nombre text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_profile_id uuid;
  v_nombre text;
  v_sesion uuid;
BEGIN
  IF p_pin IS NULL OR length(btrim(p_pin)) < 4 THEN
    RAISE EXCEPTION 'PIN_INVALIDO';
  END IF;

  SELECT up.id, up.nombre INTO v_profile_id, v_nombre
  FROM public.user_profiles up
  WHERE up.pin = btrim(p_pin)
    AND up.activo = true
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'PIN_INVALIDO';
  END IF;

  INSERT INTO public.crm_tratamiento_qr_sesiones (user_profile_id)
  VALUES (v_profile_id)
  RETURNING id INTO v_sesion;

  RETURN QUERY SELECT v_sesion, v_nombre;
END;
$$;

CREATE OR REPLACE FUNCTION public.cerrar_sesion_qr(p_sesion_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_sesion_id IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.crm_tratamiento_qr_sesiones
  SET cerrada = true
  WHERE id = p_sesion_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.registrar_toma_qr(
  p_sesion_id uuid,
  p_token text,
  p_tomada boolean,
  p_anotacion text DEFAULT ''
)
RETURNS TABLE(out_exito boolean, out_mensaje text, out_medicacion_id uuid, out_residente text, out_medicacion text, out_pauta text, out_tomada boolean, out_registrado_por text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_sesion public.crm_tratamiento_qr_sesiones%ROWTYPE;
  v_profile_id uuid;
  v_profile_nombre text;
  v_qr_id uuid;
  v_medicacion_id uuid;
  v_residente text;
  v_medicacion text;
  v_pauta text;
  v_existia boolean;
  v_anotacion text;
BEGIN
  IF p_sesion_id IS NULL THEN
    RAISE EXCEPTION 'SESION_INVALIDA';
  END IF;

  SELECT * INTO v_sesion
  FROM public.crm_tratamiento_qr_sesiones
  WHERE id = p_sesion_id
    AND cerrada = false
    AND created_at > now() - interval '12 hours';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESION_INVALIDA';
  END IF;

  SELECT up.id, up.nombre INTO v_profile_id, v_profile_nombre
  FROM public.user_profiles up
  WHERE up.id = v_sesion.user_profile_id
    AND up.activo = true;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'SESION_INVALIDA';
  END IF;

  UPDATE public.crm_tratamiento_qr_sesiones
  SET last_used_at = now()
  WHERE id = v_sesion.id;

  IF p_token IS NULL OR length(btrim(p_token)) = 0 THEN
    RETURN QUERY SELECT false, 'QR no reconocido', NULL::uuid, '', '', '', coalesce(p_tomada, false), v_profile_nombre;
    RETURN;
  END IF;

  SELECT q.id, q.medicacion_id INTO v_qr_id, v_medicacion_id
  FROM public.crm_tratamiento_qrs q
  WHERE q.token = btrim(p_token)
    AND q.activo = true;

  IF v_qr_id IS NULL THEN
    RETURN QUERY SELECT false, 'QR no reconocido', NULL::uuid, '', '', '', coalesce(p_tomada, false), v_profile_nombre;
    RETURN;
  END IF;

  v_anotacion := coalesce(btrim(p_anotacion), '');
  IF p_tomada = false AND v_anotacion = '' THEN
    RETURN QUERY SELECT false, 'Indica el motivo de no toma', v_medicacion_id, '', '', '', false, v_profile_nombre;
    RETURN;
  END IF;

  SELECT (us.nombre || ' ' || coalesce(us.apellidos, ''))::text, m.nombre, m.pauta
  INTO v_residente, v_medicacion, v_pauta
  FROM public.crm_tratamiento_medicaciones m
  JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
  JOIN public.usuarios_servicios us ON us.id = t.usuario_servicio_id
  WHERE m.id = v_medicacion_id;

  SELECT EXISTS (
    SELECT 1 FROM public.crm_tratamiento_tomas tt
    WHERE tt.medicacion_id = v_medicacion_id AND tt.fecha = current_date
  ) INTO v_existia;

  INSERT INTO public.crm_tratamiento_tomas
    (medicacion_id, fecha, tomada, anotacion, registrado_por, registrado_por_nombre, updated_at)
  VALUES
    (v_medicacion_id, current_date, p_tomada, v_anotacion, v_profile_id, v_profile_nombre, now())
  ON CONFLICT (medicacion_id, fecha) DO UPDATE
  SET tomada = excluded.tomada,
      anotacion = excluded.anotacion,
      registrado_por = excluded.registrado_por,
      registrado_por_nombre = excluded.registrado_por_nombre,
      updated_at = now();

  INSERT INTO public.crm_tratamiento_qr_lecturas
    (qr_id, medicacion_id, fecha, tomada, anotacion, sesion_id, registrado_por, registrado_por_nombre)
  VALUES
    (v_qr_id, v_medicacion_id, current_date, p_tomada, v_anotacion, v_sesion.id, v_profile_id, v_profile_nombre);

  RETURN QUERY SELECT true,
    CASE WHEN v_existia THEN 'Ya estaba registrada hoy; se ha actualizado' ELSE 'Registrada' END,
    v_medicacion_id,
    coalesce(v_residente, ''),
    coalesce(v_medicacion, ''),
    coalesce(v_pauta, ''),
    p_tomada,
    v_profile_nombre;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.asegurar_qr_tokens() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.iniciar_sesion_qr(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cerrar_sesion_qr(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.registrar_toma_qr(uuid, text, boolean, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.asegurar_qr_tokens() TO authenticated;
GRANT EXECUTE ON FUNCTION public.iniciar_sesion_qr(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_sesion_qr(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_toma_qr(uuid, text, boolean, text) TO authenticated;
