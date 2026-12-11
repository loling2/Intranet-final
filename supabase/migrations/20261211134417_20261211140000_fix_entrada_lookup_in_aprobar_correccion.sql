/*
# Fix wrong fichaje matched by correction approval (entrada lookup)

1. Purpose
- While verifying supervisor self-approvals end to end, approving a correction
  for a "salida" also stamped `timestamp_corregido` on an UNRELATED old
  `entrada` row from a different month.
- Root cause: the `entrada_propuesta` lookup in
  `aprobar_fichaje_correccion` fell back to "any entrada at or before the
  anchor fichaje's timestamp" when no entrada matched the correction's date.
  That fallback can match a fichaje from months earlier.

2. Changed functions
- `public.aprobar_fichaje_correccion`: the entrada lookup now uses the same
  predicate as the salida lookup — same date as the correction, or the exact
  fichaje referenced by the correction (`fichaje_id`). No cross-date fallback.
  If no matching entrada exists, a new corrected entrada row is created, as
  before.

3. Security
- No grants, RLS, or authorization logic changed. The authorization check is
  unchanged (admin/rrhh global, center-scoped supervisors/coordinators, and
  supervisors validating their own requests).

4. Data
- No rows are modified by this migration. The unrelated row affected during
  verification was already restored manually (timestamp_corregido cleared).
*/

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
          OR f.id = v_correction.fichaje_id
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