/*
# Guardado de anotaciones de áreas profesionales con PIN y autor automático

## 1. Objetivo
- Que cada pestaña profesional (Logopedia, Fisioterapia, etc.) guarde sus anotaciones de forma independiente y firmada.
- El navegador ya no escribe directamente en `crm_residencias_observaciones`: lo hace una función segura que valida el PIN en el servidor.
- Al validar el PIN se guardan automáticamente el nombre del trabajador titular del PIN, la fecha y la hora. Ya no se pide el nombre a mano.

## 2. Nueva función
- `crm_residencias_guardar_observacion(p_residente_id uuid, p_seccion text, p_texto text, p_pin text, p_observacion_id uuid DEFAULT NULL)`
  - Devuelve `success`, `error_code`, `observacion_id`, `autor` y `fecha`.
  - Comprueba sesión (AUTH_REQUIRED) y permisos sobre la pestaña «observaciones» del residente (NOT_AUTHORIZED), igual que el resto del módulo.
  - Valida el PIN con `validate_vehicle_pin` (solo PIN activos de la intranet): PIN_INCORRECTO si no coincide.
  - Si `p_observacion_id` es NULL inserta una anotación nueva con la sección indicada; si no, actualiza la anotación existente (mismo residente).
  - Guarda `autor_area` = nombre del titular del PIN y `fecha` = hora del servidor. Nunca acepta el nombre por parámetro.
  - SECURITY DEFINER con `search_path` fijo; errores genéricos para el navegador.

## 3. Seguridad
- Ejecución revocada para PUBLIC y anon; concedida solo a `authenticated`.
- Sin cambios en tablas, columnas ni políticas: los datos existentes se mantienen intactos.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_guardar_observacion(
  p_residente_id uuid,
  p_seccion text,
  p_texto text,
  p_pin text,
  p_observacion_id uuid DEFAULT NULL
)
RETURNS TABLE (success boolean, error_code text, observacion_id uuid, autor text, fecha timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pin_user record;
  v_fecha timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN QUERY SELECT false, 'AUTH_REQUIRED'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  IF p_texto IS NULL OR trim(p_texto) = '' THEN
    RETURN QUERY SELECT false, 'TEXTO_REQUIRED'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  IF p_seccion IS NULL OR trim(p_seccion) = '' THEN
    RETURN QUERY SELECT false, 'SECCION_REQUIRED'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.crm_residencias_residentes WHERE id = p_residente_id) THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  IF NOT public.crm_residencias_puede_acceder_residente(
    p_residente_id,
    'observaciones',
    CASE WHEN p_observacion_id IS NULL THEN 'create' ELSE 'edit' END
  ) THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  SELECT id, nombre INTO v_pin_user
  FROM public.validate_vehicle_pin(p_pin)
  LIMIT 1;

  IF v_pin_user.id IS NULL THEN
    RETURN QUERY SELECT false, 'PIN_INCORRECTO'::text, NULL::uuid, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  v_fecha := now();

  IF p_observacion_id IS NULL THEN
    INSERT INTO public.crm_residencias_observaciones (residente_id, seccion, fecha, texto, autor_area)
    VALUES (p_residente_id, trim(p_seccion), v_fecha, trim(p_texto), v_pin_user.nombre)
    RETURNING id INTO observacion_id;
  ELSE
    UPDATE public.crm_residencias_observaciones
      SET texto = trim(p_texto),
          fecha = v_fecha,
          autor_area = v_pin_user.nombre,
          updated_at = v_fecha
    WHERE id = p_observacion_id AND residente_id = p_residente_id
    RETURNING id INTO observacion_id;

    IF observacion_id IS NULL THEN
      RETURN QUERY SELECT false, 'OBSERVACION_NOT_FOUND'::text, NULL::uuid, NULL::text, NULL::timestamptz;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT true, NULL::text, observacion_id, v_pin_user.nombre, v_fecha;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_guardar_observacion(uuid, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_guardar_observacion(uuid, text, text, text, uuid) TO authenticated;
