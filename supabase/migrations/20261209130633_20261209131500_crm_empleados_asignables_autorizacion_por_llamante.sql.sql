/*
# CRM: la lista de empleados asignables se autoriza por quien consulta, no por el empleado listado

## Problema
`get_crm_empleados_asignables()` comprobaba el rol del EMPLEADO listado
(`up.role IN ('admin','rrhh')` sobre el `user_profiles` del empleado), no el rol
de quien llama. Resultado: un admin solo veía ~33 usuarios (los admin/RRHH con
empleado activo) en Permisos → Empleados.

## Cambios
- Se reescribe la función para autorizar según el PERFIL DEL LLAMANTE (`auth.uid()`):
  - admin / RRHH: TODOS los empleados activos con cuenta de usuario.
  - supervisor / coordinador: solo los empleados activos cuyo centro esté entre
    sus centros CRM (`crm_usuario_centros`), igual que hasta ahora.
  - resto de usuarios: sin filas.
- Se mantiene el formato de retorno (user_id, nombre, apellidos, puesto_tag_id),
  DISTINCT por usuario y SECURITY DEFINER con search_path fijo.

## Seguridad
- Sin parámetros del cliente: la autorización usa siempre `auth.uid()`.
- `SET search_path TO 'public'` y `SET row_security TO off` (función de lectura
  autorizativa, evita recursión de RLS).
- Ejecución revocada para PUBLIC y anon; concedida solo a `authenticated`.
- Idempotente: CREATE OR REPLACE FUNCTION.
*/

CREATE OR REPLACE FUNCTION public.get_crm_empleados_asignables()
RETURNS TABLE (
  user_id uuid,
  nombre text,
  apellidos text,
  puesto_tag_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT DISTINCT ON (e.user_id)
    e.user_id,
    e.nombre,
    e.apellidos,
    e.puesto_tag_id
  FROM public.empleados e
  JOIN public.user_profiles up ON up.id = e.user_id
  WHERE e.activo = true
    AND e.user_id IS NOT NULL
    AND (
      -- El LLAMANTE es admin o RRHH: ve todos los empleados con cuenta.
      EXISTS (
        SELECT 1 FROM public.user_profiles llamante
        WHERE llamante.id = auth.uid()
          AND llamante.activo = true
          AND (
            llamante.role IN ('admin', 'rrhh')
            OR COALESCE(llamante.roles, ARRAY[]::text[]) && ARRAY['admin', 'rrhh']::text[]
          )
      )
      -- El LLAMANTE es supervisor o coordinador: solo empleados de sus centros CRM.
      OR (
        EXISTS (
          SELECT 1 FROM public.user_profiles llamante
          WHERE llamante.id = auth.uid()
            AND llamante.activo = true
            AND (
              llamante.role IN ('supervisor', 'coordinador')
              OR COALESCE(llamante.roles, ARRAY[]::text[]) && ARRAY['supervisor', 'coordinador']::text[]
            )
        )
        AND EXISTS (
          SELECT 1
          FROM public.crm_usuario_centros scope
          WHERE scope.user_id = auth.uid()
            AND scope.centro_id = e.centro_id
        )
      )
    )
  ORDER BY e.user_id, e.nombre, e.apellidos;
$$;

REVOKE EXECUTE ON FUNCTION public.get_crm_empleados_asignables() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_empleados_asignables() TO authenticated;
