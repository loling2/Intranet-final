/*
# Exigir perfiles activos para derivar incidencias de mantenimiento

1. Objetivo
- Confirmar en servidor que solo puede derivar quien tenga activos los perfiles
  de mantenimiento y supervisor al mismo tiempo.
- Mantener la autorización de administración y RRHH únicamente para cuentas
  activas.

2. Funciones modificadas
- `mantenimiento_es_derivador`: exige que el registro de `user_profiles` esté
  activo antes de autorizar la derivación.

3. Seguridad
- La comprobación se realiza dentro de una función `SECURITY DEFINER` usando
  `auth.uid()`, por lo que no depende de la interfaz ni de datos enviados por
  el navegador.
- No se modifican datos de usuarios, empleados o incidencias.
- Se mantienen los permisos de ejecución restringidos a usuarios autenticados.

4. Notas
- La condición de destinatarios por centro de trabajo permanece en las
  funciones de listado y asignación aplicadas anteriormente.
*/

CREATE OR REPLACE FUNCTION mantenimiento_es_derivador()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
SELECT EXISTS (
  SELECT 1
  FROM user_profiles
  WHERE id = auth.uid()
    AND activo
    AND (
      role IN ('admin', 'rrhh')
      OR roles && ARRAY['admin', 'rrhh']::text[]
      OR (
        (role = 'mantenimiento' OR 'mantenimiento' = ANY(COALESCE(roles, ARRAY[]::text[])))
        AND (role = 'supervisor' OR 'supervisor' = ANY(COALESCE(roles, ARRAY[]::text[])))
      )
    )
);
$$;

REVOKE EXECUTE ON FUNCTION mantenimiento_es_derivador() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mantenimiento_es_derivador() TO authenticated;
