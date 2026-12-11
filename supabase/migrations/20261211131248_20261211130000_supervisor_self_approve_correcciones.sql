/*
# Allow supervisors to approve their own correction requests

1. Purpose
- Supervisors could see their own pending correction requests (they created them),
  but the approval function rejected them because their supervisor scope
  (assigned employees/centers) did not include their own employee record.
- The approval appeared to succeed in the interface but nothing was saved and
  the request stayed pending.

2. Changed functions
- `public.aprobar_fichaje_correccion`: the authorization check now also allows
  an active supervisor or coordinator (including the Gerontalia variants
  `supervisor_gerontalia` and `coordinador_gerontalia`) to validate a request
  when they are the requester (`user_id = auth.uid()`). Employees without a
  supervisor/coordinator role still cannot approve their own requests.
- `public.puede_ver_empleado`: the role check now recognizes the Gerontalia
  variants `supervisor_gerontalia` and `coordinador_gerontalia` alongside
  `supervisor` and `coordinador`. The employee/center scope is unchanged:
  a supervisor still only sees employees with a direct assignment or in an
  assigned center.

3. Security
- The actor is always derived from `auth.uid()`; no browser-supplied identity
  is trusted.
- Both functions remain SECURITY DEFINER with a fixed search_path, EXECUTE
  revoked from PUBLIC and anon, granted only to authenticated.
- No table, column, grant on tables, or RLS policy is changed.
- Self-approval is limited to supervisors/coordinators and recorded with
  `validado_por` / `validado_por_nombre` for audit.

4. Integrity
- No rows are modified; only function definitions are replaced. Re-applying
  this migration is safe.
*/

CREATE OR REPLACE FUNCTION public.puede_ver_empleado(p_empleado_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security = off
AS $$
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
    )
);
$$;

CREATE OR REPLACE FUNCTION public.aprobar_fichaje_correccion(
  p_correction_id uuid,
  p_aprobar boolean,
  p_respuesta text DEFAULT NULL,
  p_clasificacion text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_correction public.fichajes_correcciones%ROWTYPE;
  v_validador_nombre text;
  v_nota text;
  v_entrada_id uuid;
  v_salida_id uuid;
  v_fichaje_ancla public.fichajes%ROWTYPE;
BEGIN
  SELECT *
  INTO v_correction
  FROM public.fichajes_correcciones
  WHERE id = p_correction_id
    AND estado = 'pendiente'
  FOR UPDATE;

  IF v_correction.id IS NULL THEN
    RAISE EXCEPTION 'CORRECTION_NOT_FOUND';
  END IF;

  IF NOT (
    public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
    OR public.puede_ver_empleado(v_correction.empleado_id)
    OR (
      public.has_any_role(ARRAY['supervisor'::text, 'coordinador'::text, 'supervisor_gerontalia'::text, 'coordinador_gerontalia'::text])
      AND v_correction.user_id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT COALESCE(up.nombre, '')
  INTO v_validador_nombre
  FROM public.user_profiles up
  WHERE up.id = auth.uid();

  IF p_aprobar AND p_clasificacion IS NULL THEN
    v_nota := format('Corrección aprobada por %s: %s', COALESCE(NULLIF(v_validador_nombre, ''), 'RRHH'), v_correction.motivo);

    IF v_correction.fichaje_id IS NOT NULL THEN
      SELECT *
      INTO v_fichaje_ancla
      FROM public.fichajes
      WHERE id = v_correction.fichaje_id;
    END IF;

    IF v_correction.entrada_propuesta IS NOT NULL THEN
      SELECT f.id
      INTO v_entrada_id
      FROM public.fichajes f
      WHERE f.empleado_id = v_correction.empleado_id
        AND f.tipo_evento = 'entrada'
        AND (
          f.fecha = v_correction.fecha
          OR (
            v_fichaje_ancla.id IS NOT NULL
            AND f.timestamp <= v_fichaje_ancla.timestamp
          )
        )
      ORDER BY f.timestamp ASC
      LIMIT 1;

      IF v_entrada_id IS NULL THEN
        INSERT INTO public.fichajes (
          empleado_id,
          nombre_empleado,
          fecha,
          timestamp,
          tipo_evento,
          metodo,
          es_manual,
          nota_correccion,
          motivo_correccion,
          corregido_por,
          corregido_at
        ) VALUES (
          v_correction.empleado_id,
          v_correction.nombre_empleado,
          v_correction.fecha,
          v_correction.entrada_propuesta,
          'entrada',
          'correccion',
          true,
          v_nota,
          v_correction.motivo,
          v_validador_nombre,
          now()
        );
      ELSE
        UPDATE public.fichajes
        SET timestamp_corregido = v_correction.entrada_propuesta,
            nota_correccion = v_nota,
            motivo_correccion = v_correction.motivo,
            corregido_por = v_validador_nombre,
            corregido_at = now()
        WHERE id = v_entrada_id;
      END IF;
    END IF;

    IF v_correction.salida_propuesta IS NOT NULL THEN
      SELECT f.id
      INTO v_salida_id
      FROM public.fichajes f
      WHERE f.empleado_id = v_correction.empleado_id
        AND f.tipo_evento = 'salida'
        AND (
          f.fecha = v_correction.fecha
          OR f.id = v_correction.fichaje_id
        )
      ORDER BY f.timestamp DESC
      LIMIT 1;

      IF v_salida_id IS NULL THEN
        INSERT INTO public.fichajes (
          empleado_id,
          nombre_empleado,
          fecha,
          timestamp,
          tipo_evento,
          metodo,
          es_manual,
          nota_correccion,
          motivo_correccion,
          corregido_por,
          corregido_at
        ) VALUES (
          v_correction.empleado_id,
          v_correction.nombre_empleado,
          v_correction.fecha,
          v_correction.salida_propuesta,
          'salida',
          'correccion',
          true,
          v_nota,
          v_correction.motivo,
          v_validador_nombre,
          now()
        );
      ELSE
        UPDATE public.fichajes
        SET timestamp_corregido = v_correction.salida_propuesta,
            nota_correccion = v_nota,
            motivo_correccion = v_correction.motivo,
            corregido_por = v_validador_nombre,
            corregido_at = now()
        WHERE id = v_salida_id;
      END IF;
    END IF;
  END IF;

  UPDATE public.fichajes_correcciones
  SET estado = CASE WHEN p_aprobar THEN 'aprobada' ELSE 'rechazada' END,
      clasificacion_ausencia = CASE WHEN p_aprobar THEN p_clasificacion ELSE clasificacion_ausencia END,
      validado_por = auth.uid(),
      validado_por_nombre = NULLIF(v_validador_nombre, ''),
      respuesta_rrhh = NULLIF(btrim(p_respuesta), ''),
      validado_at = now(),
      updated_at = now()
  WHERE id = v_correction.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.aprobar_fichaje_correccion(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_fichaje_correccion(uuid, boolean, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.puede_ver_empleado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_ver_empleado(uuid) TO authenticated;