/*
# Activar la gestión completa de CRM-Residencias

1. Objetivo
- Permitir que cualquier usuario al que se asigne el perfil de acceso
  `crm_residencias` pueda trabajar en el expediente residencial sin depender
  de una asignación adicional del CRM antiguo.
- Mantener separadas las tablas nuevas de CRM-Residencias y conservar el
  sistema de permisos profesionales para otros usuarios del módulo.

2. Cambios
- Se actualiza `crm_residencias_es_admin_o_rrhh()` para reconocer el rol de
  aplicación `crm_residencias` en `user_profiles.role` o `user_profiles.roles`.
- No se eliminan, renombran ni modifican columnas o tablas existentes.

3. Seguridad
- El acceso sigue requiriendo usuario autenticado.
- La comprobación se realiza en una función SECURITY DEFINER con `auth.uid()`;
  nunca se confía en un usuario enviado por el navegador.
- Las políticas RLS existentes continúan siendo la barrera de lectura y
  escritura para las 25 tablas nuevas.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_es_admin_o_rrhh()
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
        role IN ('admin', 'rrhh', 'crm_residencias')
        OR COALESCE(roles, ARRAY[]::text[]) && ARRAY['admin', 'rrhh', 'crm_residencias']::text[]
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_es_admin_o_rrhh() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_es_admin_o_rrhh() TO authenticated;
