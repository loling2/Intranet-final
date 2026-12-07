/*
# Carpetas de documentos y calendario de CRM-Residencias

1. Objetivo
- Añadir a CRM-Residencias la pestaña «Calendario y notas».
- Crear carpetas de documentación separadas de las del CRM antiguo.
- Crear automáticamente una carpeta General y una carpeta por cada puesto profesional al crear un residente.

2. Nuevos objetos
- `crm_residencias_carpetas_documentos`: catálogo de carpetas por residente, con carpeta General o carpeta vinculada a un puesto profesional.
- `crm_residencias_documentos.carpeta_id`: relación opcional con la carpeta nueva; los documentos existentes se asignan a General.
- `crm_residencias_pestanas`: nueva pestaña `calendario_notas`.

3. Seguridad
- Todas las carpetas requieren usuario autenticado.
- Cada usuario solo puede ver General y las carpetas de sus puestos profesionales asignados; administración y RRHH conservan acceso global.
- La carpeta no puede utilizarse para cambiar de residente ni para saltarse el permiso de la pestaña Documentos.
- La creación automática se realiza mediante una función SECURITY DEFINER y un trigger de servidor.
- Las carpetas creadas manualmente quedan limitadas a administración y RRHH.
- Se mantienen políticas separadas de SELECT, INSERT, UPDATE y DELETE.

4. Compatibilidad
- No se eliminan columnas, tablas ni documentos existentes.
- Los documentos anteriores se vinculan a la carpeta General del residente correspondiente.
- Los prefijos se preparan para el almacenamiento privado y se crean físicamente cuando la interfaz abre o utiliza la carpeta.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_carpetas_documentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  perfil_id uuid NOT NULL REFERENCES public.crm_residencias_perfiles(id) ON DELETE CASCADE,
  rol_profesional_id uuid REFERENCES public.crm_residencias_roles_profesionales(id) ON DELETE CASCADE,
  codigo text NOT NULL,
  nombre text NOT NULL,
  es_general boolean NOT NULL DEFAULT false,
  wasabi_prefix text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (residente_id, codigo)
);

ALTER TABLE public.crm_residencias_documentos
  ADD COLUMN IF NOT EXISTS carpeta_id uuid REFERENCES public.crm_residencias_carpetas_documentos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS crm_residencias_carpetas_residente_idx
  ON public.crm_residencias_carpetas_documentos (residente_id, es_general, codigo);
CREATE INDEX IF NOT EXISTS crm_residencias_documentos_carpeta_idx
  ON public.crm_residencias_documentos (carpeta_id, created_at DESC);

ALTER TABLE public.crm_residencias_carpetas_documentos ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_residencias_carpetas_documentos TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_carpetas_select" ON public.crm_residencias_carpetas_documentos;
CREATE POLICY "crm_residencias_carpetas_select"
ON public.crm_residencias_carpetas_documentos FOR SELECT
TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'view')
  AND (
    public.crm_residencias_es_admin_o_rrhh()
    OR es_general
    OR EXISTS (
      SELECT 1
      FROM public.crm_residencias_usuario_roles ur
      WHERE ur.usuario_id = auth.uid()
        AND ur.rol_profesional_id = crm_residencias_carpetas_documentos.rol_profesional_id
        AND ur.activo = true
    )
  )
);

DROP POLICY IF EXISTS "crm_residencias_carpetas_insert" ON public.crm_residencias_carpetas_documentos;
CREATE POLICY "crm_residencias_carpetas_insert"
ON public.crm_residencias_carpetas_documentos FOR INSERT
TO authenticated
WITH CHECK (public.crm_residencias_es_admin_o_rrhh());

DROP POLICY IF EXISTS "crm_residencias_carpetas_update" ON public.crm_residencias_carpetas_documentos;
CREATE POLICY "crm_residencias_carpetas_update"
ON public.crm_residencias_carpetas_documentos FOR UPDATE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh())
WITH CHECK (public.crm_residencias_es_admin_o_rrhh());

DROP POLICY IF EXISTS "crm_residencias_carpetas_delete" ON public.crm_residencias_carpetas_documentos;
CREATE POLICY "crm_residencias_carpetas_delete"
ON public.crm_residencias_carpetas_documentos FOR DELETE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh());

CREATE OR REPLACE FUNCTION public.crm_residencias_crear_carpetas_residente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_perfil_id uuid;
BEGIN
  SELECT id INTO v_perfil_id
  FROM public.crm_residencias_perfiles
  WHERE codigo = 'crm-residencias'
    AND activo = true
  LIMIT 1;

  IF v_perfil_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.crm_residencias_carpetas_documentos
    (residente_id, perfil_id, rol_profesional_id, codigo, nombre, es_general, wasabi_prefix)
  VALUES
    (NEW.id, v_perfil_id, NULL, 'general', 'General', true, 'crm-residencias/documentacion/' || NEW.id || '/general/');

  INSERT INTO public.crm_residencias_carpetas_documentos
    (residente_id, perfil_id, rol_profesional_id, codigo, nombre, es_general, wasabi_prefix)
  SELECT
    NEW.id,
    r.perfil_id,
    r.id,
    r.codigo,
    r.nombre,
    false,
    'crm-residencias/documentacion/' || NEW.id || '/' || r.codigo || '/'
  FROM public.crm_residencias_roles_profesionales r
  WHERE r.perfil_id = v_perfil_id
    AND r.activo = true;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_crear_carpetas_residente() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS crm_residencias_crear_carpetas_residente_trigger ON public.crm_residencias_residentes;
CREATE TRIGGER crm_residencias_crear_carpetas_residente_trigger
AFTER INSERT ON public.crm_residencias_residentes
FOR EACH ROW
EXECUTE FUNCTION public.crm_residencias_crear_carpetas_residente();

INSERT INTO public.crm_residencias_carpetas_documentos
  (residente_id, perfil_id, rol_profesional_id, codigo, nombre, es_general, wasabi_prefix)
SELECT r.id, p.id, NULL, 'general', 'General', true, 'crm-residencias/documentacion/' || r.id || '/general/'
FROM public.crm_residencias_residentes r
CROSS JOIN public.crm_residencias_perfiles p
WHERE p.codigo = 'crm-residencias'
  AND p.activo = true
ON CONFLICT (residente_id, codigo) DO NOTHING;

INSERT INTO public.crm_residencias_carpetas_documentos
  (residente_id, perfil_id, rol_profesional_id, codigo, nombre, es_general, wasabi_prefix)
SELECT r.id, rp.perfil_id, rp.id, rp.codigo, rp.nombre, false, 'crm-residencias/documentacion/' || r.id || '/' || rp.codigo || '/'
FROM public.crm_residencias_residentes r
JOIN public.crm_residencias_perfiles p ON p.codigo = 'crm-residencias' AND p.activo = true
JOIN public.crm_residencias_roles_profesionales rp ON rp.perfil_id = p.id AND rp.activo = true
ON CONFLICT (residente_id, codigo) DO NOTHING;

UPDATE public.crm_residencias_documentos d
SET carpeta_id = c.id,
    updated_at = now()
FROM public.crm_residencias_carpetas_documentos c
WHERE d.residente_id = c.residente_id
  AND c.es_general = true
  AND d.carpeta_id IS NULL;

DROP POLICY IF EXISTS "crm_residencias_documentos_select" ON public.crm_residencias_documentos;
CREATE POLICY "crm_residencias_documentos_select"
ON public.crm_residencias_documentos FOR SELECT
TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'view')
  AND (
    carpeta_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.crm_residencias_carpetas_documentos c
      WHERE c.id = crm_residencias_documentos.carpeta_id
    )
  )
);

DROP POLICY IF EXISTS "crm_residencias_documentos_insert" ON public.crm_residencias_documentos;
CREATE POLICY "crm_residencias_documentos_insert"
ON public.crm_residencias_documentos FOR INSERT
TO authenticated
WITH CHECK (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'create')
  AND (
    carpeta_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.crm_residencias_carpetas_documentos c
      WHERE c.id = crm_residencias_documentos.carpeta_id
        AND c.residente_id = crm_residencias_documentos.residente_id
    )
  )
);

DROP POLICY IF EXISTS "crm_residencias_documentos_update" ON public.crm_residencias_documentos;
CREATE POLICY "crm_residencias_documentos_update"
ON public.crm_residencias_documentos FOR UPDATE
TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'edit')
  AND (carpeta_id IS NULL OR EXISTS (SELECT 1 FROM public.crm_residencias_carpetas_documentos c WHERE c.id = crm_residencias_documentos.carpeta_id))
)
WITH CHECK (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'edit')
  AND (carpeta_id IS NULL OR EXISTS (SELECT 1 FROM public.crm_residencias_carpetas_documentos c WHERE c.id = crm_residencias_documentos.carpeta_id AND c.residente_id = crm_residencias_documentos.residente_id))
);

DROP POLICY IF EXISTS "crm_residencias_documentos_delete" ON public.crm_residencias_documentos;
CREATE POLICY "crm_residencias_documentos_delete"
ON public.crm_residencias_documentos FOR DELETE
TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'documentos', 'delete')
  AND (carpeta_id IS NULL OR EXISTS (SELECT 1 FROM public.crm_residencias_carpetas_documentos c WHERE c.id = crm_residencias_documentos.carpeta_id))
);

INSERT INTO public.crm_residencias_pestanas (perfil_id, clave, nombre, seccion, orden, activo)
SELECT id, 'calendario_notas', 'Calendario y notas', 'general', 16, true
FROM public.crm_residencias_perfiles
WHERE codigo = 'crm-residencias'
ON CONFLICT (perfil_id, clave) DO UPDATE SET nombre = EXCLUDED.nombre, seccion = EXCLUDED.seccion, orden = EXCLUDED.orden, activo = true;

INSERT INTO public.crm_residencias_permisos (perfil_id, rol_profesional_id, pestana_id, puede_ver, puede_crear, puede_editar, puede_borrar)
SELECT p.id, r.id, t.id, true, true, true, false
FROM public.crm_residencias_perfiles p
JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = p.id AND r.activo = true
JOIN public.crm_residencias_pestanas t ON t.perfil_id = p.id AND t.clave = 'calendario_notas'
ON CONFLICT (rol_profesional_id, pestana_id) DO NOTHING;
