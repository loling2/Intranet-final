/*
# Visibilidad de residentes de CRM-Residencias por centro

1. Objetivo
- Hacer que CRM-Residencias use la misma asignación de centros que el CRM general.
- Cada trabajador autenticado verá únicamente los residentes de los centros incluidos en `crm_usuario_centros`.
- Administración y RRHH conservarán el acceso global.

2. Cambios de seguridad
- `crm_residencias_puede_acceder_residente` conserva la comprobación de permisos profesionales y añade la comprobación del centro asignado.
- Las operaciones sobre residentes existentes quedan limitadas al centro del usuario, salvo Administración y RRHH.
- La creación de residentes exige permiso de creación y un centro asignado al usuario, salvo Administración y RRHH.
- No se eliminan datos ni se modifican columnas.
- Se mantienen las políticas separadas de SELECT, INSERT, UPDATE y DELETE.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_puede_acceder_residente(
  p_residente_id uuid,
  p_pestana text,
  p_accion text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
  SELECT
    public.crm_residencias_tiene_permiso(p_pestana, p_accion)
    AND (
      public.crm_residencias_es_admin_o_rrhh()
      OR EXISTS (
        SELECT 1
        FROM public.crm_residencias_residentes residente
        JOIN public.crm_usuario_centros asignacion
          ON asignacion.centro_id = residente.centro_id
        WHERE residente.id = p_residente_id
          AND asignacion.user_id = auth.uid()
      )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_puede_acceder_residente(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_puede_acceder_residente(uuid, text, text) TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_residentes_select" ON public.crm_residencias_residentes;
CREATE POLICY "crm_residencias_residentes_select"
ON public.crm_residencias_residentes FOR SELECT TO authenticated
USING (public.crm_residencias_puede_acceder_residente(id, 'residentes', 'view'));

DROP POLICY IF EXISTS "crm_residencias_residentes_insert" ON public.crm_residencias_residentes;
CREATE POLICY "crm_residencias_residentes_insert"
ON public.crm_residencias_residentes FOR INSERT TO authenticated
WITH CHECK (
  public.crm_residencias_tiene_permiso('residentes', 'create')
  AND (
    public.crm_residencias_es_admin_o_rrhh()
    OR EXISTS (
      SELECT 1
      FROM public.crm_usuario_centros asignacion
      WHERE asignacion.user_id = auth.uid()
        AND asignacion.centro_id = centro_id
    )
  )
);

DROP POLICY IF EXISTS "crm_residencias_residentes_update" ON public.crm_residencias_residentes;
CREATE POLICY "crm_residencias_residentes_update"
ON public.crm_residencias_residentes FOR UPDATE TO authenticated
USING (public.crm_residencias_puede_acceder_residente(id, 'residentes', 'edit'))
WITH CHECK (
  public.crm_residencias_puede_acceder_residente(id, 'residentes', 'edit')
  AND (
    public.crm_residencias_es_admin_o_rrhh()
    OR EXISTS (
      SELECT 1
      FROM public.crm_usuario_centros asignacion
      WHERE asignacion.user_id = auth.uid()
        AND asignacion.centro_id = centro_id
    )
  )
);

DROP POLICY IF EXISTS "crm_residencias_residentes_delete" ON public.crm_residencias_residentes;
CREATE POLICY "crm_residencias_residentes_delete"
ON public.crm_residencias_residentes FOR DELETE TO authenticated
USING (public.crm_residencias_puede_acceder_residente(id, 'residentes', 'delete'));
