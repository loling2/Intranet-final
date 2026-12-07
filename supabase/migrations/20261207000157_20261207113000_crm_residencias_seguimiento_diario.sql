/*
# Seguimiento diario de CRM-Residencias

1. Objetivo
- Añadir una pestaña de seguimiento diario al área general de CRM-Residencias.
- Permitir que cada registro sea global o quede vinculado a un residente concreto.
- Permitir consultar el mismo registro desde el calendario general y desde la ficha individual del residente.

2. Nueva tabla
- `crm_residencias_seguimiento_diario`
- `id`: identificador único.
- `residente_id`: residente relacionado; puede ser NULL para una anotación global.
- `fecha`: día del seguimiento.
- `turno`: mañana, tarde o noche.
- `descripcion`: contenido principal obligatorio.
- `intervenciones`: actuaciones realizadas.
- `autor_id` y `autor_nombre`: persona autenticada que creó el registro, completada en servidor.
- `created_at` y `updated_at`: trazabilidad temporal.

3. Catálogo de pestañas
- Se incorpora `seguimiento_diario` dentro de Expediente General.
- Se crean permisos iniciales de lectura, creación y edición para los perfiles profesionales que ya tienen acceso general a residentes.

4. Seguridad
- RLS activado en la nueva tabla.
- Las cuatro operaciones se autorizan mediante los permisos del módulo CRM-Residencias.
- El autor no se acepta como dato fiable del navegador: un trigger lo obtiene de la sesión y de `user_profiles`.
- Se revocan las escrituras directas sobre las columnas de auditoría.
- No se concede acceso al rol `anon`.

5. Compatibilidad
- No se modifica ninguna tabla existente del CRM antiguo.
- Los registros globales se conservan cuando no tienen residente vinculado.
- Los registros vinculados se eliminan automáticamente si se elimina el expediente residencial relacionado.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_seguimiento_diario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residente_id uuid REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  turno text NOT NULL DEFAULT 'mañana',
  descripcion text NOT NULL,
  intervenciones text NOT NULL DEFAULT '',
  autor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  autor_nombre text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_residencias_seguimiento_diario_turno_check CHECK (turno IN ('mañana', 'tarde', 'noche'))
);

CREATE INDEX IF NOT EXISTS crm_residencias_seguimiento_diario_fecha_idx
  ON public.crm_residencias_seguimiento_diario (fecha DESC);
CREATE INDEX IF NOT EXISTS crm_residencias_seguimiento_diario_residente_fecha_idx
  ON public.crm_residencias_seguimiento_diario (residente_id, fecha DESC);

CREATE OR REPLACE FUNCTION public.crm_residencias_seguimiento_diario_set_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.autor_id := auth.uid();
    SELECT COALESCE(nombre, '') INTO NEW.autor_nombre
    FROM public.user_profiles
    WHERE id = auth.uid();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_residencias_seguimiento_diario_actor ON public.crm_residencias_seguimiento_diario;
CREATE TRIGGER crm_residencias_seguimiento_diario_actor
BEFORE INSERT OR UPDATE ON public.crm_residencias_seguimiento_diario
FOR EACH ROW EXECUTE FUNCTION public.crm_residencias_seguimiento_diario_set_actor();

ALTER TABLE public.crm_residencias_seguimiento_diario ENABLE ROW LEVEL SECURITY;

GRANT SELECT, DELETE ON public.crm_residencias_seguimiento_diario TO authenticated;
REVOKE INSERT ON public.crm_residencias_seguimiento_diario FROM authenticated;
GRANT INSERT (residente_id, fecha, turno, descripcion, intervenciones) ON public.crm_residencias_seguimiento_diario TO authenticated;
REVOKE UPDATE ON public.crm_residencias_seguimiento_diario FROM authenticated;
GRANT UPDATE (residente_id, fecha, turno, descripcion, intervenciones) ON public.crm_residencias_seguimiento_diario TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_seguimiento_diario_select" ON public.crm_residencias_seguimiento_diario;
CREATE POLICY "crm_residencias_seguimiento_diario_select"
ON public.crm_residencias_seguimiento_diario FOR SELECT TO authenticated
USING (public.crm_residencias_tiene_permiso('seguimiento_diario', 'view'));

DROP POLICY IF EXISTS "crm_residencias_seguimiento_diario_insert" ON public.crm_residencias_seguimiento_diario;
CREATE POLICY "crm_residencias_seguimiento_diario_insert"
ON public.crm_residencias_seguimiento_diario FOR INSERT TO authenticated
WITH CHECK (
  public.crm_residencias_tiene_permiso('seguimiento_diario', 'create')
  AND (residente_id IS NULL OR EXISTS (
    SELECT 1 FROM public.crm_residencias_residentes r WHERE r.id = residente_id
  ))
);

DROP POLICY IF EXISTS "crm_residencias_seguimiento_diario_update" ON public.crm_residencias_seguimiento_diario;
CREATE POLICY "crm_residencias_seguimiento_diario_update"
ON public.crm_residencias_seguimiento_diario FOR UPDATE TO authenticated
USING (public.crm_residencias_tiene_permiso('seguimiento_diario', 'edit'))
WITH CHECK (
  public.crm_residencias_tiene_permiso('seguimiento_diario', 'edit')
  AND (residente_id IS NULL OR EXISTS (
    SELECT 1 FROM public.crm_residencias_residentes r WHERE r.id = residente_id
  ))
);

DROP POLICY IF EXISTS "crm_residencias_seguimiento_diario_delete" ON public.crm_residencias_seguimiento_diario;
CREATE POLICY "crm_residencias_seguimiento_diario_delete"
ON public.crm_residencias_seguimiento_diario FOR DELETE TO authenticated
USING (public.crm_residencias_tiene_permiso('seguimiento_diario', 'delete'));

REVOKE EXECUTE ON FUNCTION public.crm_residencias_seguimiento_diario_set_actor() FROM PUBLIC, anon, authenticated;

INSERT INTO public.crm_residencias_pestanas (perfil_id, clave, nombre, seccion, orden)
SELECT p.id, 'seguimiento_diario', 'Seguimiento diario', 'general', 95
FROM public.crm_residencias_perfiles p
WHERE p.codigo = 'crm-residencias'
ON CONFLICT (perfil_id, clave) DO UPDATE SET nombre = EXCLUDED.nombre, seccion = EXCLUDED.seccion, orden = EXCLUDED.orden;

WITH base AS (
  SELECT p.id AS perfil_id, r.id AS rol_profesional_id, t.id AS pestana_id
  FROM public.crm_residencias_perfiles p
  JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = p.id
  JOIN public.crm_residencias_pestanas t ON t.perfil_id = p.id
  WHERE p.codigo = 'crm-residencias'
    AND t.clave = 'seguimiento_diario'
    AND r.codigo IN ('medico', 'enfermeria', 'gerocultor', 'psicologo', 'trabajador_social', 'animador_sociocultural', 'fisioterapeuta', 'dietista', 'terapeuta_ocupacional', 'supervisor', 'auxiliar', 'director', 'atencion_espiritual', 'pedagogo', 'podologo', 'educador', 'logopeda', 'psiquiatra', 'administracion', 'recepcion')
)
INSERT INTO public.crm_residencias_permisos (perfil_id, rol_profesional_id, pestana_id, puede_ver, puede_crear, puede_editar, puede_borrar)
SELECT perfil_id, rol_profesional_id, pestana_id, true, true, true, false
FROM base
ON CONFLICT (rol_profesional_id, pestana_id) DO UPDATE SET puede_ver = true, puede_crear = true, puede_editar = true;
