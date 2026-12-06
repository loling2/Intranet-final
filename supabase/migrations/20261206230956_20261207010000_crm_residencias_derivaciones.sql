/*
# Registro seguro de derivaciones hospitalarias de CRM-Residencias

## 1. Objetivo
- Registrar cada derivación de un residente a urgencias u otro destino sanitario.
- Exigir el PIN de fichaje del usuario autenticado antes de crear el registro.
- Mantener un historial auditable independiente de las tablas del CRM actual.

## 2. Nueva tabla
- `crm_residencias_derivaciones`
- `id`: identificador único.
- `residente_id`: residente derivado.
- `fecha_hora`: momento de la derivación.
- `motivo`: motivo indicado por el profesional.
- `destino`: destino sanitario.
- `medio_transporte`: medio de traslado.
- `autorizado_por`: usuario autenticado que confirmó la derivación.
- `created_at`: fecha de creación técnica.

## 3. Seguridad
- RLS activado con políticas separadas para SELECT, INSERT, UPDATE y DELETE.
- Solo usuarios autenticados con acceso a CRM-Residencias pueden consultar el historial.
- La creación desde la aplicación se realiza mediante una función SECURITY DEFINER que:
  1. Comprueba que existe una sesión autenticada.
  2. Comprueba que el usuario tiene acceso al módulo.
  3. Valida que el PIN pertenece al propio usuario autenticado.
  4. Comprueba que el residente existe.
  5. Registra el evento usando `auth.uid()` y no un identificador enviado por el navegador.
- La función no se puede ejecutar como usuario anónimo.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_derivaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha_hora timestamptz NOT NULL DEFAULT now(),
  motivo text NOT NULL,
  destino text NOT NULL DEFAULT 'Urgencias',
  medio_transporte text NOT NULL DEFAULT 'Ambulancia',
  autorizado_por uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_residencias_derivaciones_residente_fecha_idx
  ON public.crm_residencias_derivaciones (residente_id, fecha_hora DESC);

ALTER TABLE public.crm_residencias_derivaciones ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.crm_residencias_derivaciones TO authenticated;

DROP POLICY IF EXISTS "crm derivaciones select autorizados" ON public.crm_residencias_derivaciones;
CREATE POLICY "crm derivaciones select autorizados"
ON public.crm_residencias_derivaciones FOR SELECT
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh());

DROP POLICY IF EXISTS "crm derivaciones insert autorizado" ON public.crm_residencias_derivaciones;
CREATE POLICY "crm derivaciones insert autorizado"
ON public.crm_residencias_derivaciones FOR INSERT
TO authenticated
WITH CHECK (public.crm_residencias_es_admin_o_rrhh() AND autorizado_por = auth.uid());

DROP POLICY IF EXISTS "crm derivaciones update autorizados" ON public.crm_residencias_derivaciones;
CREATE POLICY "crm derivaciones update autorizados"
ON public.crm_residencias_derivaciones FOR UPDATE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh())
WITH CHECK (public.crm_residencias_es_admin_o_rrhh() AND autorizado_por = auth.uid());

DROP POLICY IF EXISTS "crm derivaciones delete autorizados" ON public.crm_residencias_derivaciones;
CREATE POLICY "crm derivaciones delete autorizados"
ON public.crm_residencias_derivaciones FOR DELETE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh());

CREATE OR REPLACE FUNCTION public.crm_residencias_crear_derivacion(
  p_residente_id uuid,
  p_pin text,
  p_motivo text DEFAULT 'Derivación a urgencias',
  p_destino text DEFAULT 'Urgencias',
  p_medio_transporte text DEFAULT 'Ambulancia'
)
RETURNS TABLE(derivacion_id uuid, fecha_hora timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_pin_user_id uuid;
  v_derivacion_id uuid;
  v_fecha_hora timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.crm_residencias_es_admin_o_rrhh() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT vp.id
  INTO v_pin_user_id
  FROM public.validate_vehicle_pin(trim(p_pin)) vp
  WHERE vp.id = v_user_id
  LIMIT 1;

  IF v_pin_user_id IS NULL THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.crm_residencias_residentes r WHERE r.id = p_residente_id
  ) THEN
    RAISE EXCEPTION 'RESIDENT_NOT_FOUND';
  END IF;

  IF nullif(btrim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'MOTIVO_REQUIRED';
  END IF;

  INSERT INTO public.crm_residencias_derivaciones (
    residente_id, motivo, destino, medio_transporte, autorizado_por
  ) VALUES (
    p_residente_id,
    btrim(p_motivo),
    coalesce(nullif(btrim(p_destino), ''), 'Urgencias'),
    coalesce(nullif(btrim(p_medio_transporte), ''), 'Ambulancia'),
    v_user_id
  )
  RETURNING id, crm_residencias_derivaciones.fecha_hora
  INTO v_derivacion_id, v_fecha_hora;

  RETURN QUERY SELECT v_derivacion_id, v_fecha_hora;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_crear_derivacion(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_crear_derivacion(uuid, text, text, text, text) TO authenticated;
