/*
# Acceso controlado a fotos de incidencias

1. Objetivo
- Permitir que usuarios autenticados suban fotografías de incidencias al bucket
  existente `incidencias-fotos`.
- Mantener la lectura pública compatible con las fotografías históricas del CRM.
- Limitar las escrituras a las carpetas conocidas `incidencias/` y `mantenimiento/`.

2. Seguridad
- Se añaden políticas separadas de SELECT, INSERT, UPDATE y DELETE sobre
  `storage.objects`.
- Solo usuarios autenticados pueden escribir.
- Se conserva el límite de tipos de imagen del bucket y se amplía el tamaño máximo
  a 10 MB para el nuevo formulario.
*/

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/gif', 'image/webp']::text[]
WHERE id = 'incidencias-fotos';

DROP POLICY IF EXISTS "incidencias_fotos_select" ON storage.objects;
CREATE POLICY "incidencias_fotos_select" ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'incidencias-fotos');

DROP POLICY IF EXISTS "incidencias_fotos_insert" ON storage.objects;
CREATE POLICY "incidencias_fotos_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'incidencias-fotos'
  AND (storage.foldername(name))[1] IN ('incidencias', 'mantenimiento')
);

DROP POLICY IF EXISTS "incidencias_fotos_update" ON storage.objects;
CREATE POLICY "incidencias_fotos_update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'incidencias-fotos' AND (storage.foldername(name))[1] IN ('incidencias', 'mantenimiento'))
WITH CHECK (bucket_id = 'incidencias-fotos' AND (storage.foldername(name))[1] IN ('incidencias', 'mantenimiento'));

DROP POLICY IF EXISTS "incidencias_fotos_delete" ON storage.objects;
CREATE POLICY "incidencias_fotos_delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'incidencias-fotos' AND (storage.foldername(name))[1] IN ('incidencias', 'mantenimiento'));
