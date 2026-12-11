/*
# get_empleado_supervisores: also match multi-role supervisors

1. Purpose
- The previous version of `get_empleado_supervisores` only matched users whose
  PRIMARY role (`user_profiles.role`) is supervisor/coordinador. Users like
  Patricia Sánchez Vega, whose primary role is "crm" but whose `roles` array
  includes "supervisor", were never found, so their correction-request
  notifications skipped the editable "Correo de informe" and fell back to the
  profile/RRHH mailbox.

2. Modified Function
- `get_empleado_supervisores(p_empleado_id uuid)`: same behavior, but also
  accepts users whose `roles` array contains any of supervisor / coordinador /
  supervisor_gerontalia / coordinador_gerontalia (mirroring how the incidence
  report selects responsables with `roles.ov.{...}`).

3. Security
- Unchanged: SECURITY DEFINER, `SET search_path = public`, EXECUTE revoked from
  PUBLIC/anon, granted to authenticated and service_role.

4. Notes
- No data changes, no RLS changes, idempotent (CREATE OR REPLACE).
*/

CREATE OR REPLACE FUNCTION get_empleado_supervisores(p_empleado_id uuid)
RETURNS TABLE (supervisor_id uuid, email text)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT up.id, up.email
  FROM user_profiles up
  WHERE (
    up.role IN ('supervisor','coordinador','supervisor_gerontalia','coordinador_gerontalia')
    OR up.roles && ARRAY['supervisor','coordinador','supervisor_gerontalia','coordinador_gerontalia']::text[]
  )
  AND up.activo = true
  AND (
    up.id IN (
      SELECT sa.supervisor_id FROM supervisor_asignaciones sa
      WHERE sa.empleado_id = p_empleado_id
    )
    OR up.id IN (
      SELECT sc.supervisor_id FROM supervisor_centros sc
      WHERE sc.centro_id IN (
        SELECT e.centro_id FROM empleados e WHERE e.id = p_empleado_id
        UNION
        SELECT c.id FROM centros c
        WHERE c.nombre IN (
          SELECT e.centro_trabajo FROM empleados e WHERE e.id = p_empleado_id
        )
      )
    )
  )
  LIMIT 1
$$;

REVOKE EXECUTE ON FUNCTION get_empleado_supervisores(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_empleado_supervisores(uuid) TO authenticated, service_role;
