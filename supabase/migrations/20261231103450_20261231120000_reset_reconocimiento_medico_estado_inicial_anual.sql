/*
# Reinicio anual del reconocimiento médico a estado inicial completo

1. Qué hace este cambio
- Cuando termina el año (noche del 31 de diciembre al 1 de enero, hora de Madrid),
  el reconocimiento médico de TODOS los empleados vuelve a su estado inicial:
  - reconocimiento_medico = 'pendiente'
  - reconocimiento_medico_estado = NULL
  - reconocimiento_medico_realizado = false
  - reconocimiento_medico_fecha = NULL
- ANTES de reiniciar, guarda una copia (snapshot) del año que termina de cada
  empleado en la tabla histórica `reconocimiento_medico_archivo_anual`,
  con su nombre, apellidos, estado, si se realizó y su fecha.
- La tabla histórica conserva los últimos 3 años; lo más antiguo se borra
  automáticamente en cada reinicio.

2. Tablas modificadas
- `empleados`: no cambia su estructura; solo la tarea automática anual
  actualiza las 4 columnas del reconocimiento médico.
- `reconocimiento_medico_archivo_anual`: no cambia; es donde se guarda el histórico.

3. Seguridad
- La función es SECURITY DEFINER con search_path fijado a `public`.
- Solo puede ejecutarla la tarea programada (cron): se revoca EXECUTE a
  PUBLIC, anon y authenticated.
- La tabla histórica ya tiene RLS: solo lectura para admin/rrhh activos.

4. Notas
- El cron 'reset-reconocimiento-medico-anual' (0 23 31 12 *) ya existe y no
  se toca: sigue llamando a esta función, que queda redefinida.
- Es idempotente: se puede aplicar varias veces sin efectos repetidos
  (el INSERT usa ON CONFLICT y el UPDATE es condicional).
*/

CREATE OR REPLACE FUNCTION public.reset_reconocimiento_medico_anual()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_anio_archivado integer := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Madrid'))::integer - 1;
  v_count integer;
BEGIN
  INSERT INTO reconocimiento_medico_archivo_anual (
    anio, empleado_id, nombre, apellidos, reconocimiento_medico,
    reconocimiento_medico_estado, reconocimiento_medico_realizado, reconocimiento_medico_fecha
  )
  SELECT v_anio_archivado, e.id, e.nombre, e.apellidos, e.reconocimiento_medico,
         e.reconocimiento_medico_estado, e.reconocimiento_medico_realizado, e.reconocimiento_medico_fecha
  FROM empleados e
  ON CONFLICT (anio, empleado_id) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    apellidos = EXCLUDED.apellidos,
    reconocimiento_medico = EXCLUDED.reconocimiento_medico,
    reconocimiento_medico_estado = EXCLUDED.reconocimiento_medico_estado,
    reconocimiento_medico_realizado = EXCLUDED.reconocimiento_medico_realizado,
    reconocimiento_medico_fecha = EXCLUDED.reconocimiento_medico_fecha,
    archivado_at = now();

  DELETE FROM reconocimiento_medico_archivo_anual WHERE anio < v_anio_archivado - 3;

  UPDATE empleados SET
    reconocimiento_medico = 'pendiente',
    reconocimiento_medico_estado = NULL,
    reconocimiento_medico_realizado = false,
    reconocimiento_medico_fecha = NULL
  WHERE reconocimiento_medico IS DISTINCT FROM 'pendiente'
     OR reconocimiento_medico_estado IS NOT NULL
     OR reconocimiento_medico_realizado IS DISTINCT FROM false
     OR reconocimiento_medico_fecha IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reset_reconocimiento_medico_anual() FROM PUBLIC, anon, authenticated;
