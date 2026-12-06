/*
# Aplicar correctamente las correcciones de fichajes

1. Objetivo
- Evitar que una petición aparezca como aprobada cuando la hora propuesta no se ha incorporado al registro de jornada.
- Crear automáticamente el evento de entrada o salida que no existía cuando RRHH aprueba una corrección de un fichaje incompleto o no fichado.
- Mantener la hora original y guardar la propuesta aprobada como hora efectiva corregida.

2. Función modificada
- `public.aprobar_fichaje_correccion(p_correction_id, p_aprobar, p_respuesta, p_clasificacion)`.
- Comprueba en el servidor que la persona que valida tiene permiso para gestionar la petición.
- Actualiza la petición y los eventos de fichaje en una única operación de base de datos.
- Para una entrada o salida inexistente, crea un evento manual con la hora aprobada.
- Para una petición rechazada, no modifica ningún fichaje.
- Para días libres o permisos aprobados, registra la clasificación sin crear horas trabajadas.

3. Seguridad
- La función usa `auth.uid()` para identificar al validador y no acepta la identidad desde el navegador.
- Solo pueden ejecutarla usuarios autenticados con rol global de gestión o con acceso al empleado asignado.
- Se revoca la ejecución pública y anónima.
- No se cambian tablas, columnas ni políticas RLS existentes.

4. Integridad de datos
- Las horas originales nunca se sobrescriben.
- Las correcciones se aplican de forma transaccional junto con el cambio de estado de la petición.
- La función es reemplazable y segura para volver a aplicar esta migración.
*/

CREATE OR REPLACE FUNCTION public.aprobar_fichaje_correccion(
  p_correction_id uuid,
  p_aprobar boolean,
  p_respuesta text DEFAULT NULL,
  p_clasificacion text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_correction public.fichajes_correcciones%ROWTYPE;
  v_validador_nombre text;
  v_nota text;
  v_entrada_id uuid;
  v_salida_id uuid;
  v_fichaje_ancla public.fichajes%ROWTYPE;
BEGIN
  SELECT *
  INTO v_correction
  FROM public.fichajes_correcciones
  WHERE id = p_correction_id
    AND estado = 'pendiente'
  FOR UPDATE;

  IF v_correction.id IS NULL THEN
    RAISE EXCEPTION 'CORRECTION_NOT_FOUND';
  END IF;

  IF NOT (
    public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
    OR public.puede_ver_empleado(v_correction.empleado_id)
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT COALESCE(up.nombre, '')
  INTO v_validador_nombre
  FROM public.user_profiles up
  WHERE up.id = auth.uid();

  IF p_aprobar AND p_clasificacion IS NULL THEN
    v_nota := format('Corrección aprobada por %s: %s', COALESCE(NULLIF(v_validador_nombre, ''), 'RRHH'), v_correction.motivo);

    IF v_correction.fichaje_id IS NOT NULL THEN
      SELECT *
      INTO v_fichaje_ancla
      FROM public.fichajes
      WHERE id = v_correction.fichaje_id;
    END IF;

    IF v_correction.entrada_propuesta IS NOT NULL THEN
      SELECT f.id
      INTO v_entrada_id
      FROM public.fichajes f
      WHERE f.empleado_id = v_correction.empleado_id
        AND f.tipo_evento = 'entrada'
        AND (
          f.fecha = v_correction.fecha
          OR (
            v_fichaje_ancla.id IS NOT NULL
            AND f.timestamp <= v_fichaje_ancla.timestamp
          )
        )
      ORDER BY f.timestamp ASC
      LIMIT 1;

      IF v_entrada_id IS NULL THEN
        INSERT INTO public.fichajes (
          empleado_id,
          nombre_empleado,
          fecha,
          timestamp,
          tipo_evento,
          metodo,
          es_manual,
          nota_correccion,
          motivo_correccion,
          corregido_por,
          corregido_at
        ) VALUES (
          v_correction.empleado_id,
          v_correction.nombre_empleado,
          v_correction.fecha,
          v_correction.entrada_propuesta,
          'entrada',
          'correccion',
          true,
          v_nota,
          v_correction.motivo,
          v_validador_nombre,
          now()
        );
      ELSE
        UPDATE public.fichajes
        SET timestamp_corregido = v_correction.entrada_propuesta,
            nota_correccion = v_nota,
            motivo_correccion = v_correction.motivo,
            corregido_por = v_validador_nombre,
            corregido_at = now()
        WHERE id = v_entrada_id;
      END IF;
    END IF;

    IF v_correction.salida_propuesta IS NOT NULL THEN
      SELECT f.id
      INTO v_salida_id
      FROM public.fichajes f
      WHERE f.empleado_id = v_correction.empleado_id
        AND f.tipo_evento = 'salida'
        AND (
          f.fecha = v_correction.fecha
          OR f.id = v_correction.fichaje_id
        )
      ORDER BY f.timestamp DESC
      LIMIT 1;

      IF v_salida_id IS NULL THEN
        INSERT INTO public.fichajes (
          empleado_id,
          nombre_empleado,
          fecha,
          timestamp,
          tipo_evento,
          metodo,
          es_manual,
          nota_correccion,
          motivo_correccion,
          corregido_por,
          corregido_at
        ) VALUES (
          v_correction.empleado_id,
          v_correction.nombre_empleado,
          v_correction.fecha,
          v_correction.salida_propuesta,
          'salida',
          'correccion',
          true,
          v_nota,
          v_correction.motivo,
          v_validador_nombre,
          now()
        );
      ELSE
        UPDATE public.fichajes
        SET timestamp_corregido = v_correction.salida_propuesta,
            nota_correccion = v_nota,
            motivo_correccion = v_correction.motivo,
            corregido_por = v_validador_nombre,
            corregido_at = now()
        WHERE id = v_salida_id;
      END IF;
    END IF;
  END IF;

  UPDATE public.fichajes_correcciones
  SET estado = CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END,
      clasificacion_ausencia = CASE WHEN p_aprobar THEN p_clasificacion ELSE clasificacion_ausencia END,
      validado_por = auth.uid(),
      validado_por_nombre = NULLIF(v_validador_nombre, ''),
      respuesta_rrhh = NULLIF(btrim(p_respuesta), ''),
      validado_at = now(),
      updated_at = now()
  WHERE id = v_correction.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.aprobar_fichaje_correccion(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_fichaje_correccion(uuid, boolean, text, text) TO authenticated;