/*
# Panel principal de CRM-Residencias y gestión de permisos

1. Objetivo
- Preparar el panel CRM-Residencias para mostrar las cuatro entradas principales del CRM: Residentes, Incidencias, Actividades y Permisos.
- Añadir una clave de permiso genérica para Actividades sin modificar las tablas del CRM antiguo.
- Permitir que supervisores y coordinadores gestionen la configuración de permisos, además de administración y RRHH.

2. Cambios de configuración
- Se añade la pestaña `actividades` al catálogo de CRM-Residencias, dentro del área general.
- Se crean permisos iniciales de visualización, creación y edición para los perfiles profesionales existentes.
- La pestaña `incidencias` existente se mantiene y continúa siendo la referencia de permisos para las incidencias del expediente.

3. Seguridad
- Se crea `crm_residencias_puede_gestionar_permisos()`, que valida el rol de aplicación del usuario autenticado.
- Las cuatro políticas de `crm_residencias_permisos` pasan a exigir esa función para insertar, actualizar o borrar permisos.
- Las actividades aceptan el permiso genérico `actividades` o el permiso específico `actividades_enfermeria`, conservando el acceso profesional ya existente.
- No se modifican columnas, datos de residentes ni tablas del CRM antiguo.

4. Notas importantes
- Administración, RRHH, supervisión y coordinación pueden abrir y guardar la configuración de permisos.
- La autorización sigue comprobándose en servidor mediante `auth.uid()` y RLS; ocultar una opción en pantalla no es la única barrera.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_puede_gestionar_permisos()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND activo = true
      AND (
        role IN ('admin', 'rrhh', 'supervisor', 'coordinador')
        OR COALESCE(roles, ARRAY[]::text[]) && ARRAY['admin', 'rrhh', 'supervisor', 'coordinador']::text[]
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_puede_gestionar_permisos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_puede_gestionar_permisos() TO authenticated;

INSERT INTO public.crm_residencias_pestanas (perfil_id, clave, nombre, seccion, orden)
SELECT id, 'actividades', 'Actividades', 'general', 15
FROM public.crm_residencias_perfiles
WHERE codigo = 'crm-residencias'
ON CONFLICT (perfil_id, clave) DO UPDATE SET nombre = EXCLUDED.nombre, seccion = EXCLUDED.seccion, orden = EXCLUDED.orden;

WITH base AS (
  SELECT p.id AS perfil_id, r.id AS rol_profesional_id, t.id AS pestana_id
  FROM public.crm_residencias_perfiles p
  JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = p.id
  JOIN public.crm_residencias_pestanas t ON t.perfil_id = p.id
  WHERE p.codigo = 'crm-residencias' AND t.clave = 'actividades'
)
INSERT INTO public.crm_residencias_permisos (perfil_id, rol_profesional_id, pestana_id, puede_ver, puede_crear, puede_editar, puede_borrar)
SELECT perfil_id, rol_profesional_id, pestana_id, true, true, true, false
FROM base
ON CONFLICT (rol_profesional_id, pestana_id) DO UPDATE
SET puede_ver = true, puede_crear = true, puede_editar = true;

DROP POLICY IF EXISTS "crm_residencias_permisos_insert" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_insert"
ON public.crm_residencias_permisos FOR INSERT TO authenticated
WITH CHECK (public.crm_residencias_puede_gestionar_permisos());

DROP POLICY IF EXISTS "crm_residencias_permisos_update" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_update"
ON public.crm_residencias_permisos FOR UPDATE TO authenticated
USING (public.crm_residencias_puede_gestionar_permisos())
WITH CHECK (public.crm_residencias_puede_gestionar_permisos());

DROP POLICY IF EXISTS "crm_residencias_permisos_delete" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_delete"
ON public.crm_residencias_permisos FOR DELETE TO authenticated
USING (public.crm_residencias_puede_gestionar_permisos());

DROP POLICY IF EXISTS "crm_residencias_actividades_select" ON public.crm_residencias_actividades;
CREATE POLICY "crm_residencias_actividades_select"
ON public.crm_residencias_actividades FOR SELECT TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'actividades', 'view')
  OR public.crm_residencias_puede_acceder_residente(residente_id, 'actividades_enfermeria', 'view')
);

DROP POLICY IF EXISTS "crm_residencias_actividades_insert" ON public.crm_residencias_actividades;
CREATE POLICY "crm_residencias_actividades_insert"
ON public.crm_residencias_actividades FOR INSERT TO authenticated
WITH CHECK (
  public.crm_residencias_puede_acceder_residente(residente_id, 'actividades', 'create')
  OR public.crm_residencias_puede_acceder_residente(residente_id, 'actividades_enfermeria', 'create')
);

DROP POLICY IF EXISTS "crm_residencias_actividades_update" ON public.crm_residencias_actividades;
CREATE POLICY "crm_residencias_actividades_update"
ON public.crm_residencias_actividades FOR UPDATE TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'actividades', 'edit')
  OR public.crm_residencias_puede_acceder_residente(residente_id, 'actividades_enfermeria', 'edit')
)
WITH CHECK (
  public.crm_residencias_puede_acceder_residente(residente_id, 'actividades', 'edit')
  OR public.crm_residencias_puede_acceder_residente(residente_id, 'actividades_enfermeria', 'edit')
);

DROP POLICY IF EXISTS "crm_residencias_actividades_delete" ON public.crm_residencias_actividades;
CREATE POLICY "crm_residencias_actividades_delete"
ON public.crm_residencias_actividades FOR DELETE TO authenticated
USING (
  public.crm_residencias_puede_acceder_residente(residente_id, 'actividades', 'delete')
  OR public.crm_residencias_puede_acceder_residente(residente_id, 'actividades_enfermeria', 'delete')
);