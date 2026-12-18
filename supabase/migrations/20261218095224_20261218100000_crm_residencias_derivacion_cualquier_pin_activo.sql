/*
# Derivación sanitaria: cualquier usuario autenticado con PIN válido

## 1. Objetivo
- Que cualquier usuario con sesión pueda generar la derivación sanitaria.
- El único requisito además de la sesión es un PIN activo de la intranet, validado en servidor.

## 2. Cambios
- Se elimina el requisito interno de rol admin/RRHH dentro de la función
  `crm_residencias_crear_derivacion`, que rechazaba a los demás perfiles
  (error NOT_AUTHORIZED) antes de llegar a validar el PIN.
- No cambia nada más: sesión obligatoria, PIN activo obligatorio, residente y
  motivo verificados, auditoría con el titular del PIN (autorizado_por y nombre).

## 3. Seguridad
- Sigue siendo una función SECURITY DEFINER con search_path fijo.
- La sesión se obtiene de auth.uid(), nunca de parámetros.
- El nombre registrado se obtiene del PIN validado en servidor.
- Permisos de ejecución sin cambios: solo authenticated.
*/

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