/*
# Coordinador: ver fichajes de sus centros asignados (crm_usuario_centros)

## Problem
puede_ver_empleado() solo cubre la cadena coordinador -> supervisores
(coordinador_supervisores). Un coordinador con centros asignados directamente
en crm_usuario_centros no veia los fichajes de los empleados de esos centros.

## Changes
- Amplia puede_ver_empleado() con una clausula OR extra: si el llamante es
  coordinador y el empleado pertenece a uno de sus centros en
  crm_usuario_centros, tiene acceso (SELECT en fichajes via
  admin_rrhh_select_fichajes).
- Sin cambios de permisos ni tablas nuevas; misma firma y SECURITY DEFINER.
*/

CREATE OR REPLACE FUNCTION public.puede_ver_empleado(p_empleado_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $function$
SELECT p_empleado_id IS NOT NULL AND EXISTS (
SELECT 1
FROM public.user_profiles up
WHERE up.id = auth.uid()
AND up.activo = true
AND (
up.role = ANY(ARRAY['supervisor', 'coordinador', 'supervisor_gerontalia', 'coordinador_gerontalia'])
OR up.roles && ARRAY['supervisor', 'coordinador', 'supervisor_gerontalia', 'coordinador_gerontalia']::text[]
)
AND (
EXISTS (
SELECT 1
FROM public.supervisor_asignaciones sa
WHERE sa.supervisor_id = up.id
AND sa.empleado_id = p_empleado_id
)
OR EXISTS (
SELECT 1
FROM public.supervisor_centros sc
JOIN public.empleados e ON e.centro_id = sc.centro_id
WHERE sc.supervisor_id = up.id
AND e.id = p_empleado_id
)
OR (
(up.role = 'coordinador' OR 'coordinador' = ANY(up.roles))
AND EXISTS (
SELECT 1
FROM public.coordinador_supervisores cs
JOIN public.supervisor_asignaciones sa ON sa.supervisor_id = cs.supervisor_id
WHERE cs.coordinador_id = up.id
AND sa.empleado_id = p_empleado_id
)
)
OR (
(up.role = 'coordinador' OR 'coordinador' = ANY(up.roles))
AND EXISTS (
SELECT 1
FROM public.coordinador_supervisores cs
JOIN public.supervisor_centros sc ON sc.supervisor_id = cs.supervisor_id
JOIN public.empleados e ON e.centro_id = sc.centro_id
WHERE cs.coordinador_id = up.id
AND e.id = p_empleado_id
)
)
OR (
(up.role = 'coordinador' OR 'coordinador' = ANY(up.roles))
AND EXISTS (
SELECT 1
FROM public.crm_usuario_centros c
JOIN public.empleados e ON e.centro_id = c.centro_id
WHERE c.user_id = up.id
AND e.id = p_empleado_id
)
)
)
);
$function$;
