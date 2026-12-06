/*
# Permitir cualquier PIN interno y auditar quién imprime la derivación

## 1. Objetivo
- Mantener el acceso al módulo protegido para el usuario autenticado.
- Permitir que la confirmación use cualquier PIN activo de la intranet, no solo el PIN del usuario que tiene la sesión abierta.
- Registrar de forma legible quién introdujo el PIN y generó el informe.

## 2. Cambios de datos
- Añade `autorizado_por_nombre` a `crm_residencias_derivaciones`.
- El valor conserva el nombre asociado al PIN en el momento de la impresión.
- `fecha_hora` ya existente conserva el día, fecha y hora de la derivación/impresión.
- `autorizado_por` pasa a guardar el usuario propietario del PIN validado.

## 3. Cambios de seguridad
- La función sigue exigiendo una sesión autenticada y acceso autorizado al módulo CRM-Residencias.
- La validación del PIN continúa realizándose en servidor mediante `validate_vehicle_pin`.
- El navegador no puede indicar ni falsear el nombre de la persona: se obtiene de la cuenta asociada al PIN.
- Se mantienen la función SECURITY DEFINER, el `search_path` fijo y los permisos de ejecución existentes.

## 4. Compatibilidad
- La modificación es idempotente.
- No elimina ni modifica datos existentes.
- Las derivaciones anteriores mantienen su fecha y persona identificada por `autorizado_por`; el nuevo nombre queda disponible para los registros nuevos.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'crm_residencias_derivaciones'
      AND column_name = 'autorizado_por_nombre'
  ) THEN
    ALTER TABLE public.crm_residencias_derivaciones
      ADD COLUMN autorizado_por_nombre text;
  END IF;
END $$;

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
  v_session_user_id uuid := auth.uid();
  v_pin_user_id uuid;
  v_pin_nombre text;
  v_derivacion_id uuid;
  v_fecha_hora timestamptz;
BEGIN
  IF v_session_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.crm_residencias_es_admin_o_rrhh() THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT vp.id, vp.nombre
  INTO v_pin_user_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp
  LIMIT 1;

  IF v_pin_user_id IS NULL OR nullif(btrim(coalesce(v_pin_nombre, '')), '') IS NULL THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.crm_residencias_residentes r
    WHERE r.id = p_residente_id
  ) THEN
    RAISE EXCEPTION 'RESIDENT_NOT_FOUND';
  END IF;

  IF nullif(btrim(coalesce(p_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'MOTIVO_REQUIRED';
  END IF;

  INSERT INTO public.crm_residencias_derivaciones (
    residente_id,
    motivo,
    destino,
    medio_transporte,
    autorizado_por,
    autorizado_por_nombre
  )
  VALUES (
    p_residente_id,
    btrim(p_motivo),
    coalesce(nullif(btrim(p_destino), ''), 'Urgencias'),
    coalesce(nullif(btrim(p_medio_transporte), ''), 'Ambulancia'),
    v_pin_user_id,
    btrim(v_pin_nombre)
  )
  RETURNING id, crm_residencias_derivaciones.fecha_hora
  INTO v_derivacion_id, v_fecha_hora;

  RETURN QUERY SELECT v_derivacion_id, v_fecha_hora;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_crear_derivacion(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_crear_derivacion(uuid, text, text, text, text) TO authenticated;