/*
# Fix access to fichajes and correction requests by role

1. Purpose
- Restores the expected visibility of employee time records and correction requests.
- Ensures admin and RRHH profiles receive the complete correction queue.
- Keeps supervisor and coordinator access limited to employees in their assigned scope.

2. Modified access rules
- `fichajes`: replaces the SELECT and UPDATE policies so they recognize both the legacy `role` field and the multi-role `roles` array.
- `fichajes_correcciones`: replaces the SELECT and UPDATE policies with the same role-aware rules and explicit center/society scope.

3. Role behavior
- `admin`, `rrhh` and `auditor`: can read all fichajes and correction requests.
- `rrhh_gerontalia`: can read and manage records belonging to the Gerontalia society, including legacy correction requests without a society value.
- `supervisor` and `coordinador`: can read and validate only requests and fichajes belonging to their assigned employees/centers.
- Employees continue to see their own correction requests.

4. Security
- All authorization is evaluated server-side through `auth.uid()` and existing SECURITY DEFINER helpers.
- No client-supplied user, center, or society identifier is trusted for authorization.
- No rows or columns are deleted or changed.
*/

DROP POLICY IF EXISTS "admin_rrhh_select_fichajes" ON public.fichajes;
CREATE POLICY "admin_rrhh_select_fichajes"
ON public.fichajes FOR SELECT
TO authenticated
USING (
  public.has_any_role(ARRAY['admin', 'auditor', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND EXISTS (
      SELECT 1
      FROM public.empleados e
      WHERE e.id = fichajes.empleado_id
        AND e.id_sociedad = public.my_scope_society_id()
    )
  )
  OR public.puede_ver_empleado(fichajes.empleado_id)
);

DROP POLICY IF EXISTS "admin_rrhh_update_fichajes" ON public.fichajes;
CREATE POLICY "admin_rrhh_update_fichajes"
ON public.fichajes FOR UPDATE
TO authenticated
USING (
  public.has_any_role(ARRAY['admin', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND EXISTS (
      SELECT 1
      FROM public.empleados e
      WHERE e.id = fichajes.empleado_id
        AND e.id_sociedad = public.my_scope_society_id()
    )
  )
  OR public.puede_ver_empleado(fichajes.empleado_id)
)
WITH CHECK (
  public.has_any_role(ARRAY['admin', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND EXISTS (
      SELECT 1
      FROM public.empleados e
      WHERE e.id = fichajes.empleado_id
        AND e.id_sociedad = public.my_scope_society_id()
    )
  )
  OR public.puede_ver_empleado(fichajes.empleado_id)
);

DROP POLICY IF EXISTS "select_own_or_admin_correcciones" ON public.fichajes_correcciones;
CREATE POLICY "select_own_or_admin_correcciones"
ON public.fichajes_correcciones FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR public.has_any_role(ARRAY['admin', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND (
      sociedad_id = public.my_scope_society_id()
      OR sociedad_id IS NULL
    )
  )
  OR public.puede_ver_empleado(empleado_id)
);

DROP POLICY IF EXISTS "update_own_or_admin_correcciones" ON public.fichajes_correcciones;
CREATE POLICY "update_own_or_admin_correcciones"
ON public.fichajes_correcciones FOR UPDATE
TO authenticated
USING (
  user_id = auth.uid()
  OR public.has_any_role(ARRAY['admin', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND (
      sociedad_id = public.my_scope_society_id()
      OR sociedad_id IS NULL
    )
  )
  OR public.puede_ver_empleado(empleado_id)
)
WITH CHECK (
  user_id = auth.uid()
  OR public.has_any_role(ARRAY['admin', 'rrhh']::text[])
  OR (
    public.has_any_role(ARRAY['rrhh_gerontalia']::text[])
    AND (
      sociedad_id = public.my_scope_society_id()
      OR sociedad_id IS NULL
    )
  )
  OR public.puede_ver_empleado(empleado_id)
);

REVOKE EXECUTE ON FUNCTION public.has_any_role(text[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.puede_ver_empleado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_role(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.puede_ver_empleado(uuid) TO authenticated;
