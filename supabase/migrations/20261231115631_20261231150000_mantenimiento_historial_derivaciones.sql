/*
# Permitir registrar derivaciones en la trazabilidad de mantenimiento

1. Objetivo
- Corregir el guardado de una derivación desde el selector “Derivar a...”.
- Mantener la trazabilidad completa del parte de mantenimiento sin cambiar los
  datos existentes ni ampliar quién puede derivar.

2. Tablas modificadas
- `mantenimiento_incidencia_historial`
- Se sustituye la restricción del campo `tipo` para aceptar también `asignacion`,
  que identifica una derivación a una persona del centro de trabajo Mantenimiento.
- Se mantienen los tipos existentes `creacion`, `estado` y `anotacion`.

3. Seguridad
- No se modifican las políticas RLS ni los permisos de las tablas.
- La autorización continúa realizándose dentro de
  `mantenimiento_asignar_incidencia`, que valida al usuario que deriva y al
  destinatario en el servidor.

4. Datos y compatibilidad
- No se eliminan filas ni columnas.
- La modificación permite que las derivaciones futuras se guarden de forma
  atómica junto con su registro de trazabilidad.
- La operación es idempotente y puede repetirse sin duplicar la restricción.
*/

ALTER TABLE public.mantenimiento_incidencia_historial
  DROP CONSTRAINT IF EXISTS mantenimiento_incidencia_historial_tipo_check;

ALTER TABLE public.mantenimiento_incidencia_historial
  ADD CONSTRAINT mantenimiento_incidencia_historial_tipo_check
  CHECK (tipo IN ('creacion', 'estado', 'asignacion', 'anotacion'));
