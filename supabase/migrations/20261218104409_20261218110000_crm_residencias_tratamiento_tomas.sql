/*
# CRM-Residencias: registro de tomas de medicación (Sí / No con motivo)

## Cambios
1. Nueva tabla `crm_residencias_tratamiento_tomas`: una fila por tratamiento y día.
   - `tratamiento_id`: tratamiento de la pestaña Tratamientos al que pertenece la toma (se borra con él).
   - `fecha`: día al que corresponde la toma.
   - `tomada`: true = se la tomó, false = no se la tomó.
   - `motivo`: motivo obligatorio cuando no se la tomó.
   - `registrado_por`: se rellena automáticamente con el usuario de la sesión; el cliente no puede fijarlo.
   - Restricción única (tratamiento_id, fecha): una sola anotación por tratamiento y día.
   - Sin fila para un día = pendiente.

## Seguridad
- RLS activado con 4 políticas (select/insert/update/delete) que reaprovechan el acceso
  por residente y pestaña ya existente (`crm_residencias_puede_acceder_residente`, pestaña 'tratamientos'),
  igual que la tabla hermana `crm_residencias_tratamiento_horarios`.
- Permisos por columnas: solo se puede insertar/actualizar lo que el usuario escribe
  (tratamiento, fecha, tomada, motivo); `registrado_por` lo fija la base de datos.

## Notas
- Migración idempotente (IF NOT EXISTS, DROP POLICY IF EXISTS).
- No modifica ninguna tabla existente.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_tratamiento_tomas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tratamiento_id uuid NOT NULL REFERENCES public.crm_residencias_tratamientos(id) ON DELETE CASCADE,
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  tomada boolean NOT NULL,
  motivo text NOT NULL DEFAULT '',
  registrado_por uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tratamiento_id, fecha)
);

CREATE INDEX IF NOT EXISTS crm_residencias_tomas_fecha_idx ON public.crm_residencias_tratamiento_tomas (fecha);

ALTER TABLE public.crm_residencias_tratamiento_tomas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.crm_residencias_tratamiento_tomas TO authenticated;
GRANT INSERT (tratamiento_id, fecha, tomada, motivo) ON public.crm_residencias_tratamiento_tomas TO authenticated;
GRANT UPDATE (tomada, motivo) ON public.crm_residencias_tratamiento_tomas TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_tomas_select" ON public.crm_residencias_tratamiento_tomas;
CREATE POLICY "crm_residencias_tomas_select" ON public.crm_residencias_tratamiento_tomas FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.crm_residencias_tratamientos parent
    WHERE parent.id = crm_residencias_tratamiento_tomas.tratamiento_id
      AND public.crm_residencias_puede_acceder_residente(parent.residente_id, 'tratamientos', 'view')
  ));

DROP POLICY IF EXISTS "crm_residencias_tomas_insert" ON public.crm_residencias_tratamiento_tomas;
CREATE POLICY "crm_residencias_tomas_insert" ON public.crm_residencias_tratamiento_tomas FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.crm_residencias_tratamientos parent
    WHERE parent.id = crm_residencias_tratamiento_tomas.tratamiento_id
      AND public.crm_residencias_puede_acceder_residente(parent.residente_id, 'tratamientos', 'create')
  ));

DROP POLICY IF EXISTS "crm_residencias_tomas_update" ON public.crm_residencias_tratamiento_tomas;
CREATE POLICY "crm_residencias_tomas_update" ON public.crm_residencias_tratamiento_tomas FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.crm_residencias_tratamientos parent
    WHERE parent.id = crm_residencias_tratamiento_tomas.tratamiento_id
      AND public.crm_residencias_puede_acceder_residente(parent.residente_id, 'tratamientos', 'edit')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.crm_residencias_tratamientos parent
    WHERE parent.id = crm_residencias_tratamiento_tomas.tratamiento_id
      AND public.crm_residencias_puede_acceder_residente(parent.residente_id, 'tratamientos', 'edit')
  ));

DROP POLICY IF EXISTS "crm_residencias_tomas_delete" ON public.crm_residencias_tratamiento_tomas;
CREATE POLICY "crm_residencias_tomas_delete" ON public.crm_residencias_tratamiento_tomas FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.crm_residencias_tratamientos parent
    WHERE parent.id = crm_residencias_tratamiento_tomas.tratamiento_id
      AND public.crm_residencias_puede_acceder_residente(parent.residente_id, 'tratamientos', 'delete')
  ));
