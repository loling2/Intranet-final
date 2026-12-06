/*
# Reconciliar correcciones de fichajes ya aprobadas

1. Objetivo
- Reparar las peticiones antiguas que aparecen como aprobadas pero no llegaron a crear o actualizar el evento de fichaje.
- Hacer que los informes y cualquier lectura directa de `fichajes` reflejen las horas aprobadas.

2. Datos reparados
- Se toma únicamente la última corrección aprobada por empleado y fecha.
- Si falta una entrada propuesta, se crea un evento manual de corrección.
- Si falta una salida propuesta, se crea un evento manual de corrección.
- Si el evento ya existe, se actualiza únicamente `timestamp_corregido` y los campos de auditoría.

3. Seguridad e integridad
- Solo se procesan correcciones con estado `aprobada` y con empleado identificado.
- La operación es idempotente: volver a aplicarla no duplica eventos ya creados.
- Las horas originales de `timestamp` no se modifican ni se elimina ningún registro.
- No se modifican políticas RLS ni se amplían permisos del navegador.
*/

WITH latest AS (
  SELECT DISTINCT ON (c.empleado_id, c.fecha)
    c.id,
    c.empleado_id,
    c.nombre_empleado,
    c.fecha,
    c.entrada_propuesta,
    c.salida_propuesta,
    c.motivo,
    c.validado_por_nombre
  FROM public.fichajes_correcciones c
  WHERE c.estado = 'aprobada'
    AND c.empleado_id IS NOT NULL
    AND (c.entrada_propuesta IS NOT NULL OR c.salida_propuesta IS NOT NULL)
  ORDER BY c.empleado_id, c.fecha, c.created_at DESC
)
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
)
SELECT
  latest.empleado_id,
  latest.nombre_empleado,
  latest.fecha,
  latest.entrada_propuesta,
  'entrada',
  'correccion',
  true,
  format('Corrección aprobada por %s: %s', COALESCE(NULLIF(latest.validado_por_nombre, ''), 'RRHH'), latest.motivo),
  latest.motivo,
  latest.validado_por_nombre,
  now()
FROM latest
WHERE latest.entrada_propuesta IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.fichajes f
    WHERE f.empleado_id = latest.empleado_id
      AND f.fecha = latest.fecha
      AND f.tipo_evento = 'entrada'
  );

WITH latest AS (
  SELECT DISTINCT ON (c.empleado_id, c.fecha)
    c.id,
    c.empleado_id,
    c.nombre_empleado,
    c.fecha,
    c.entrada_propuesta,
    c.salida_propuesta,
    c.motivo,
    c.validado_por_nombre
  FROM public.fichajes_correcciones c
  WHERE c.estado = 'aprobada'
    AND c.empleado_id IS NOT NULL
    AND (c.entrada_propuesta IS NOT NULL OR c.salida_propuesta IS NOT NULL)
  ORDER BY c.empleado_id, c.fecha, c.created_at DESC
)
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
)
SELECT
  latest.empleado_id,
  latest.nombre_empleado,
  latest.fecha,
  latest.salida_propuesta,
  'salida',
  'correccion',
  true,
  format('Corrección aprobada por %s: %s', COALESCE(NULLIF(latest.validado_por_nombre, ''), 'RRHH'), latest.motivo),
  latest.motivo,
  latest.validado_por_nombre,
  now()
FROM latest
WHERE latest.salida_propuesta IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.fichajes f
    WHERE f.empleado_id = latest.empleado_id
      AND f.fecha = latest.fecha
      AND f.tipo_evento = 'salida'
  );

WITH latest AS (
  SELECT DISTINCT ON (c.empleado_id, c.fecha)
    c.empleado_id,
    c.fecha,
    c.entrada_propuesta,
    c.motivo,
    c.validado_por_nombre
  FROM public.fichajes_correcciones c
  WHERE c.estado = 'aprobada'
    AND c.empleado_id IS NOT NULL
    AND c.entrada_propuesta IS NOT NULL
  ORDER BY c.empleado_id, c.fecha, c.created_at DESC
)
UPDATE public.fichajes f
SET timestamp_corregido = latest.entrada_propuesta,
    motivo_correccion = latest.motivo,
    corregido_por = latest.validado_por_nombre,
    corregido_at = now()
FROM latest
WHERE f.id = (
    SELECT entry.id
    FROM public.fichajes entry
    WHERE entry.empleado_id = latest.empleado_id
      AND entry.fecha = latest.fecha
      AND entry.tipo_evento = 'entrada'
    ORDER BY entry.timestamp ASC
    LIMIT 1
  );

WITH latest AS (
  SELECT DISTINCT ON (c.empleado_id, c.fecha)
    c.empleado_id,
    c.fecha,
    c.salida_propuesta,
    c.motivo,
    c.validado_por_nombre
  FROM public.fichajes_correcciones c
  WHERE c.estado = 'aprobada'
    AND c.empleado_id IS NOT NULL
    AND c.salida_propuesta IS NOT NULL
  ORDER BY c.empleado_id, c.fecha, c.created_at DESC
)
UPDATE public.fichajes f
SET timestamp_corregido = latest.salida_propuesta,
    motivo_correccion = latest.motivo,
    corregido_por = latest.validado_por_nombre,
    corregido_at = now()
FROM latest
WHERE f.id = (
    SELECT exit_row.id
    FROM public.fichajes exit_row
    WHERE exit_row.empleado_id = latest.empleado_id
      AND exit_row.fecha = latest.fecha
      AND exit_row.tipo_evento = 'salida'
    ORDER BY exit_row.timestamp DESC
    LIMIT 1
  );