/*
# Tratamientos inyectables y rescate permanente

## Cambios funcionales
1. Añade `inyectable` a cada línea de medicación, con valor predeterminado `false` para no alterar tratamientos existentes.
2. Crea el rescate permanente del residente, separado del historial diario de actuaciones y sin fechas de caducidad.
3. El rescate permanente admite varias líneas con nombre, dosis e indicaciones.
4. La confirmación de una medicación inyectable como administrada se valida en servidor y solo se permite a personal activo cuyo puesto o titulación indique enfermería, medicina o doctorado.

## Seguridad
- Las tablas nuevas tienen RLS y cuatro políticas separadas por operación.
- La lectura requiere acceso al módulo de tratamientos del residente.
- Las modificaciones requieren nivel `total` o `editar`.
- Las tomas dejan de aceptar INSERT/UPDATE directo desde el navegador y se guardan mediante funciones con `SECURITY DEFINER`, `search_path` fijo y ejecución solo para usuarios autenticados.
- La comprobación se repite en la confirmación individual y masiva.

## Notas
- `crm_rescates` mantiene su función actual como historial fechado de rescates realizados.
- El rescate permanente se guarda en `crm_residente_rescates` y `crm_rescate_lineas`.
- La migración es idempotente y no elimina ni modifica datos existentes.
*/

ALTER TABLE public.crm_tratamiento_medicaciones
  ADD COLUMN IF NOT EXISTS inyectable boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.crm_residente_rescates (
  usuario_servicio_id uuid PRIMARY KEY REFERENCES public.usuarios_servicios(id) ON DELETE CASCADE,
  observaciones text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_rescate_lineas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_servicio_id uuid NOT NULL REFERENCES public.usuarios_servicios(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  dosis text NOT NULL DEFAULT '',
  indicaciones text NOT NULL DEFAULT '',
  orden integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_rescate_lineas_usuario
  ON public.crm_rescate_lineas (usuario_servicio_id, orden);

ALTER TABLE public.crm_residente_rescates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_rescate_lineas ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_residente_rescates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_rescate_lineas TO authenticated;

DROP POLICY IF EXISTS "crm_residente_rescates_select" ON public.crm_residente_rescates;
CREATE POLICY "crm_residente_rescates_select" ON public.crm_residente_rescates FOR SELECT TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IS NOT NULL);
DROP POLICY IF EXISTS "crm_residente_rescates_insert" ON public.crm_residente_rescates;
CREATE POLICY "crm_residente_rescates_insert" ON public.crm_residente_rescates FOR INSERT TO authenticated
  WITH CHECK (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));
DROP POLICY IF EXISTS "crm_residente_rescates_update" ON public.crm_residente_rescates;
CREATE POLICY "crm_residente_rescates_update" ON public.crm_residente_rescates FOR UPDATE TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'))
  WITH CHECK (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));
DROP POLICY IF EXISTS "crm_residente_rescates_delete" ON public.crm_residente_rescates;
CREATE POLICY "crm_residente_rescates_delete" ON public.crm_residente_rescates FOR DELETE TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));

DROP POLICY IF EXISTS "crm_rescate_lineas_select" ON public.crm_rescate_lineas;
CREATE POLICY "crm_rescate_lineas_select" ON public.crm_rescate_lineas FOR SELECT TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IS NOT NULL);
DROP POLICY IF EXISTS "crm_rescate_lineas_insert" ON public.crm_rescate_lineas;
CREATE POLICY "crm_rescate_lineas_insert" ON public.crm_rescate_lineas FOR INSERT TO authenticated
  WITH CHECK (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));
DROP POLICY IF EXISTS "crm_rescate_lineas_update" ON public.crm_rescate_lineas;
CREATE POLICY "crm_rescate_lineas_update" ON public.crm_rescate_lineas FOR UPDATE TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'))
  WITH CHECK (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));
DROP POLICY IF EXISTS "crm_rescate_lineas_delete" ON public.crm_rescate_lineas;
CREATE POLICY "crm_rescate_lineas_delete" ON public.crm_rescate_lineas FOR DELETE TO authenticated
  USING (public.get_crm_tratamiento_nivel(usuario_servicio_id) IN ('total', 'editar'));

CREATE OR REPLACE FUNCTION public.crm_puede_administrar_inyectable(p_empleado_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.empleados e
    WHERE e.id = p_empleado_id AND e.activo = true
      AND (
        lower(coalesce(e.puesto, '') || ' ' || coalesce(e.titulacion_habilitante, '')) LIKE '%enfermer%'
        OR lower(coalesce(e.puesto, '') || ' ' || coalesce(e.titulacion_habilitante, '')) LIKE '%medic%'
        OR lower(coalesce(e.puesto, '') || ' ' || coalesce(e.titulacion_habilitante, '')) LIKE '%doctor%'
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.crm_puede_administrar_inyectable(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_puede_administrar_inyectable(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_guardar_toma(
  p_medicacion_id uuid, p_fecha date, p_tomada boolean, p_anotacion text
)
RETURNS TABLE (out_autorizado_por text, out_updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_nivel text;
  v_inyectable boolean;
  v_usuario_id uuid;
  v_nombre text;
  v_empleado_id uuid;
  v_anotacion text := btrim(coalesce(p_anotacion, ''));
  v_updated_at timestamptz := now();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT t.usuario_servicio_id, m.inyectable, public.get_crm_tratamiento_nivel(t.usuario_servicio_id)
  INTO v_usuario_id, v_inyectable, v_nivel
  FROM public.crm_tratamiento_medicaciones m
  JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
  WHERE m.id = p_medicacion_id;
  IF v_usuario_id IS NULL OR v_nivel IS NULL THEN RAISE EXCEPTION 'MEDICACION_NO_AUTORIZADA'; END IF;
  IF NOT p_tomada AND v_anotacion = '' THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO'; END IF;

  SELECT e.id, e.nombre INTO v_empleado_id, v_nombre
  FROM public.empleados e
  WHERE e.user_id = auth.uid() AND e.activo = true
  ORDER BY e.updated_at DESC LIMIT 1;
  IF v_inyectable AND p_tomada AND NOT public.crm_puede_administrar_inyectable(v_empleado_id) THEN
    RAISE EXCEPTION 'INYECTABLE_NO_AUTORIZADO';
  END IF;

  INSERT INTO public.crm_tratamiento_tomas
    (medicacion_id, fecha, tomada, anotacion, registrado_por, registrado_por_nombre, updated_at)
  VALUES
    (p_medicacion_id, p_fecha, p_tomada, CASE WHEN p_tomada THEN '' ELSE v_anotacion END,
     auth.uid(), coalesce(nullif(btrim(v_nombre), ''), 'Usuario'), v_updated_at)
  ON CONFLICT (medicacion_id, fecha) DO UPDATE
  SET tomada = excluded.tomada, anotacion = excluded.anotacion,
      registrado_por = excluded.registrado_por, registrado_por_nombre = excluded.registrado_por_nombre,
      updated_at = excluded.updated_at;
  RETURN QUERY SELECT coalesce(nullif(btrim(v_nombre), ''), 'Usuario'), v_updated_at;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.crm_guardar_toma(uuid, date, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_guardar_toma(uuid, date, boolean, text) TO authenticated;
REVOKE INSERT, UPDATE ON public.crm_tratamiento_tomas FROM authenticated;
GRANT SELECT ON public.crm_tratamiento_tomas TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_confirmar_tomas_masivas(
  p_fecha date, p_medicacion_ids uuid[], p_tomadas boolean[], p_motivos text[], p_pin text
)
RETURNS TABLE (out_guardadas integer, out_autorizado_por text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_pin_id uuid; v_pin_nombre text; v_pin_empleado_id uuid; v_pin_email text;
  v_total integer; v_i integer; v_mid uuid; v_tomada boolean; v_motivo text;
  v_us_id uuid; v_residente text; v_inyectable boolean; v_si integer := 0; v_no integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_pin IS NULL OR length(btrim(p_pin)) = 0 THEN RAISE EXCEPTION 'PIN_INCORRECTO'; END IF;
  SELECT v.id, v.nombre, v.empleado_id INTO v_pin_id, v_pin_nombre, v_pin_empleado_id
  FROM public.validate_vehicle_pin(btrim(p_pin)) v;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INCORRECTO'; END IF;
  SELECT up.email INTO v_pin_email FROM public.user_profiles up WHERE up.id = v_pin_id;
  v_total := coalesce(array_length(p_medicacion_ids, 1), 0);
  IF v_total = 0 OR coalesce(array_length(p_tomadas, 1), 0) <> v_total OR coalesce(array_length(p_motivos, 1), 0) <> v_total THEN
    RAISE EXCEPTION 'DATOS_INVALIDOS';
  END IF;

  FOR v_i IN 1..v_total LOOP
    v_mid := p_medicacion_ids[v_i]; v_tomada := p_tomadas[v_i]; v_motivo := btrim(coalesce(p_motivos[v_i], ''));
    SELECT us.id, (us.nombre || ' ' || coalesce(us.apellidos, ''))::text, m.inyectable
    INTO v_us_id, v_residente, v_inyectable
    FROM public.crm_tratamiento_medicaciones m
    JOIN public.crm_tratamientos t ON t.id = m.tratamiento_id
    JOIN public.usuarios_servicios us ON us.id = t.usuario_servicio_id
    WHERE m.id = v_mid AND public.get_crm_tratamiento_nivel(t.usuario_servicio_id) IS NOT NULL;
    IF v_us_id IS NULL THEN RAISE EXCEPTION 'MEDICACION_INVALIDA'; END IF;
    IF NOT v_tomada AND v_motivo = '' THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO'; END IF;
    IF v_inyectable AND v_tomada AND NOT public.crm_puede_administrar_inyectable(v_pin_empleado_id) THEN
      RAISE EXCEPTION 'INYECTABLE_NO_AUTORIZADO';
    END IF;
    INSERT INTO public.crm_tratamiento_tomas
      (medicacion_id, fecha, tomada, anotacion, registrado_por, registrado_por_nombre, updated_at)
    VALUES (v_mid, p_fecha, v_tomada, CASE WHEN v_tomada THEN '' ELSE v_motivo END, v_pin_id, v_pin_nombre, now())
    ON CONFLICT (medicacion_id, fecha) DO UPDATE
    SET tomada = excluded.tomada, anotacion = excluded.anotacion,
        registrado_por = excluded.registrado_por, registrado_por_nombre = excluded.registrado_por_nombre,
        updated_at = now();
    IF v_tomada THEN v_si := v_si + 1; ELSE v_no := v_no + 1; END IF;
  END LOOP;

  INSERT INTO public.audit_logs (evento, descripcion, autor_id, autor_nombre, autor_email, entidad, entidad_id, metadata)
  VALUES ('tratamiento_tomas_confirmadas', format('Confirmación de medicaciones (%s sí, %s no) mediante PIN de intranet', v_si, v_no),
    auth.uid(), v_pin_nombre, coalesce(v_pin_email, ''), 'usuarios_servicios', v_us_id::text,
    jsonb_build_object('residente_nombre', coalesce(v_residente, ''), 'fecha', p_fecha, 'total', v_total, 'tomadas_si', v_si, 'tomadas_no', v_no));
  RETURN QUERY SELECT v_total, v_pin_nombre;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.crm_confirmar_tomas_masivas(date, uuid[], boolean[], text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_confirmar_tomas_masivas(date, uuid[], boolean[], text[], text) TO authenticated;
