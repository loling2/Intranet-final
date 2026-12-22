/*
# Ajustar lectura de centros CRM por perfil

## 1. Objetivo
- Mantener la lectura de la propia asignación CRM para cualquier empleado activo.
- Limitar la lectura de asignaciones de terceros a admin, RRHH, supervisor y
  coordinador con alcance de centro.
- Evitar que el filtro de centros de Permisos amplíe la visibilidad de empleados
  normales.

## 2. Cambios
- `crm_puede_ver_centro(uuid)` solo concede alcance compartido a perfiles de
  gestión CRM y conserva el alcance de los centros de supervisores vinculados a
  cada coordinador.
- La política SELECT de `crm_usuario_centros` permite además la propia fila del
  usuario autenticado.

## 3. Seguridad
- No se crean tablas ni se modifican columnas.
- No se eliminan registros.
- Las escrituras continúan limitadas por `crm_puede_gestionar_centro`.
*/

CREATE OR REPLACE FUNCTION public.crm_puede_ver_centro(p_centro_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT EXISTS (
  SELECT 1
  FROM public.user_profiles up
  WHERE up.id = auth.uid()
    AND COALESCE(up.activo, true)
    AND (
      up.role IN ('admin', 'rrhh')
      OR up.roles && ARRAY['admin', 'rrhh']::text[]
      OR (
        (
          up.role IN ('supervisor', 'coordinador')
          OR up.roles && ARRAY['supervisor', 'coordinador']::text[]
        )
        AND (
          EXISTS (
            SELECT 1
            FROM public.crm_usuario_centros propio
            WHERE propio.user_id = auth.uid()
              AND propio.centro_id = p_centro_id
          )
          OR EXISTS (
            SELECT 1
            FROM public.coordinador_supervisores cs
            JOIN public.crm_usuario_centros supervisor_centro
              ON supervisor_centro.user_id = cs.supervisor_id
            WHERE cs.coordinador_id = auth.uid()
              AND supervisor_centro.centro_id = p_centro_id
          )
        )
      )
    )
);
$function$;

DROP POLICY IF EXISTS "select_crm_usuario_centros" ON public.crm_usuario_centros;
CREATE POLICY "select_crm_usuario_centros" ON public.crm_usuario_centros FOR SELECT
TO authenticated
USING (user_id = auth.uid() OR public.crm_puede_ver_centro(centro_id));
