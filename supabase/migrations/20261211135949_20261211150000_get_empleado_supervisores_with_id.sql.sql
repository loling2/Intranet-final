/*
# Notification recipients: supervisor id + email for correction requests

1. Purpose
- The nightly incidence report already honours the editable "Correo de informe"
  per responsable stored in `ui_settings` (keys `incidence_report_sup_email_<id>`
  and `incidence_report_sup_sender_cuenta_<id>`).
- The correction-request notification (`send-email` edge function) only knew the
  supervisor's EMAIL (via `get_empleado_supervisor_email`), so it could never look
  up those settings. This made the report arrive at the changed mailbox while the
  notifications went to the original profile mailbox.

2. New Function
- `get_empleado_supervisores(p_empleado_id uuid)` returns
  `(supervisor_id uuid, email text)`: the active responsable assigned to an
  employee (direct assignment `supervisor_asignaciones`, or via their center in
  `supervisor_centros`, matching `empleados.centro_id` or `centro_trabajo`).
  Recognizes roles supervisor / coordinador and their `_gerontalia` variants.
  Returns the first match, mirroring `get_empleado_supervisor_email`.

3. Security
- SECURITY DEFINER with `SET search_path = public` (same as the existing helper).
- EXECUTE revoked from PUBLIC/anon; granted to `authenticated` (the requester's
  own notification flow) and `service_role` (edge functions use the service key).

4. Notes
- No data changes, no RLS changes, fully idempotent.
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
  WHERE up.role IN ('supervisor','coordinador','supervisor_gerontalia','coordinador_gerontalia')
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
