/*
# Registro de rescates con PIN y alcance por centros

## Cambios funcionales
1. El registro diario de un rescate se realiza mediante una función del servidor.
2. La función recibe y valida el residente, la fecha y hora, el método, la medicación,
   la dosis, la descripción y el PIN introducido.
3. El residente debe ser visible para la persona que ha iniciado sesión según sus
   asignaciones de centro o asignación directa al residente.
4. El titular del PIN validado queda guardado como persona que registra el rescate.

## Seguridad
- Se mantiene la lectura de `crm_rescates` según el permiso CRM del residente.
- Se revoca el INSERT directo de `crm_rescates` para usuarios autenticados.
- La nueva función usa `SECURITY DEFINER`, `search_path` fijo y solo está disponible
  como RPC para usuarios autenticados.
- La comprobación de visibilidad y del PIN se ejecuta en servidor, no solo en el navegador.

## Notas
- No se eliminan ni modifican rescates existentes.
- `crm_rescates` continúa siendo el historial fechado de actuaciones del día.
*/

CREATE OR REPLACE FUNCTION public.crm_registrar_rescate(
  p_usuario_servicio_id uuid,
  p_fecha_hora timestamptz,
  p_metodo text,
  p_medicacion text,
  p_dosis text,
  p_descripcion text,
  p_pin text
)
RETURNS TABLE (out_id uuid, out_registrado_por text, out_fecha_hora timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_pin_id uuid;
  v_pin_nombre text;
  v_residente_visible boolean;
  v_medicacion text := btrim(coalesce(p_medicacion, ''));
  v_dosis text := btrim(coalesce(p_dosis, ''));
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF p_usuario_servicio_id IS NULL OR p_fecha_hora IS NULL OR p_metodo IS NULL
     OR p_metodo NOT IN ('quimico', 'fuerza_fisica', 'ambos') THEN
    RAISE EXCEPTION 'DATOS_INVALIDOS';
  END IF;
  IF v_descripcion = '' THEN
    RAISE EXCEPTION 'DESCRIPCION_REQUERIDA';
  END IF;
  IF p_metodo IN ('quimico', 'ambos') AND v_medicacion = '' THEN
    RAISE EXCEPTION 'MEDICACION_REQUERIDA';
  END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  SELECT public.crm_puede_ver_residente(p_usuario_servicio_id)
  INTO v_residente_visible;
  IF NOT coalesce(v_residente_visible, false) THEN
    RAISE EXCEPTION 'RESIDENTE_NO_VISIBLE';
  END IF;

  SELECT v.id, v.nombre
  INTO v_pin_id, v_pin_nombre
  FROM public.validate_vehicle_pin(btrim(p_pin)) v;
  IF v_pin_id IS NULL THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  INSERT INTO public.crm_rescates (
    usuario_servicio_id, fecha_hora, metodo, medicacion, dosis, descripcion,
    registrado_por, registrado_por_nombre
  )
  VALUES (
    p_usuario_servicio_id, p_fecha_hora, p_metodo, v_medicacion, v_dosis, v_descripcion,
    v_pin_id, coalesce(nullif(btrim(v_pin_nombre), ''), 'Usuario')
  )
  RETURNING id, fecha_hora INTO v_id, out_fecha_hora;

  out_id := v_id;
  out_registrado_por := coalesce(nullif(btrim(v_pin_nombre), ''), 'Usuario');
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_registrar_rescate(uuid, timestamptz, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_registrar_rescate(uuid, timestamptz, text, text, text, text, text) TO authenticated;
REVOKE INSERT ON public.crm_rescates FROM authenticated;
GRANT SELECT ON public.crm_rescates TO authenticated;