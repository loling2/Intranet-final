/*
# Bloqueo explícito de escrituras directas en incidencias de mantenimiento

1. Objetivo
- Mantener las cuatro operaciones RLS separadas en cada tabla nueva.
- Impedir que el navegador pueda insertar, modificar o borrar auditoría,
  incidencias, notas o fotografías saltándose las funciones servidor.

2. Seguridad
- SELECT conserva las reglas de alcance por usuario y centro.
- INSERT, UPDATE y DELETE quedan explícitamente denegados a la API directa.
- Las funciones SECURITY DEFINER existentes siguen siendo el único camino de
  creación, cambio de estado, anotación y registro de fotos.
*/

DROP POLICY IF EXISTS "mantenimiento_incidencias_insert_denied" ON mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_insert_denied" ON mantenimiento_incidencias FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_incidencias_update_denied" ON mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_update_denied" ON mantenimiento_incidencias FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_incidencias_delete_denied" ON mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_delete_denied" ON mantenimiento_incidencias FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "mantenimiento_historial_insert_denied" ON mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_insert_denied" ON mantenimiento_incidencia_historial FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_historial_update_denied" ON mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_update_denied" ON mantenimiento_incidencia_historial FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_historial_delete_denied" ON mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_delete_denied" ON mantenimiento_incidencia_historial FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "mantenimiento_notas_insert_denied" ON mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_insert_denied" ON mantenimiento_incidencia_notas FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_notas_update_denied" ON mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_update_denied" ON mantenimiento_incidencia_notas FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_notas_delete_denied" ON mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_delete_denied" ON mantenimiento_incidencia_notas FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "mantenimiento_fotos_insert_denied" ON mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_insert_denied" ON mantenimiento_incidencia_fotos FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_fotos_update_denied" ON mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_update_denied" ON mantenimiento_incidencia_fotos FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "mantenimiento_fotos_delete_denied" ON mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_delete_denied" ON mantenimiento_incidencia_fotos FOR DELETE TO authenticated USING (false);
