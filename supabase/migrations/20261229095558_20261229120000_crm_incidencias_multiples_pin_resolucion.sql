/*
# Incidencias CRM: varios residentes, resolución, PIN y auditoría

1. Objetivo
- Permitir que una incidencia del CRM esté relacionada con uno o varios residentes.
- Añadir el campo de resolución para explicar cómo quedó resuelta la incidencia.
- Exigir un PIN activo de intranet para crear y editar incidencias.
- Registrar en `audit_logs` quién realizó cada alta o edición, con la fecha, el título y los residentes afectados.

2. Nuevas tablas
- `crm_incidencias_residentes`
  - `incidencia_id`: incidencia relacionada.
  - `usuario_servicio_id`: residente relacionado.
  - La clave primaria evita repetir el mismo residente en una incidencia.

3. Tabla modificada
- `crm_incidencias`
  - `resolucion`: texto opcional con la solución aplicada.
  - Las incidencias existentes se conservan y se relacionan automáticamente con su residente actual.

4. Operaciones protegidas
- `crm_crear_incidencia`: valida sesión, PIN, residentes visibles, centro, estado y prioridad; crea la incidencia, sus relaciones y el log en una sola operación.
- `crm_editar_incidencia`: valida las mismas condiciones, actualiza los datos, reemplaza las relaciones de residentes y registra la edición en una sola operación.

5. Seguridad
- Las escrituras directas del navegador sobre `crm_incidencias` quedan revocadas para `authenticated`; la aplicación debe usar las funciones protegidas.
- La relación de residentes solo se puede consultar según la visibilidad CRM del residente. Sus escrituras directas quedan bloqueadas y solo las realizan las funciones protegidas.
- Las funciones son `SECURITY DEFINER`, fijan `search_path`, derivan el autor del PIN validado y no aceptan el nombre del autor desde el navegador.
- Las funciones solo se pueden ejecutar con una sesión autenticada.

6. Auditoría
- Alta: evento `incidencia_created`.
- Edición: evento `incidencia_updated`.
- El lector de logs del CRM incluye ambos eventos junto con los logs anteriores.

7. Conservación de datos
- No se eliminan incidencias ni residentes.
- Las relaciones antiguas se migran a la nueva tabla mediante `ON CONFLICT DO NOTHING`.
*/

ALTER TABLE public.crm_incidencias
  ADD COLUMN IF NOT EXISTS resolucion text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.crm_incidencias_residentes (
  incidencia_id uuid NOT NULL REFERENCES public.crm_incidencias(id) ON DELETE CASCADE,
  usuario_servicio_id uuid NOT NULL REFERENCES public.usuarios_servicios(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (incidencia_id, usuario_servicio_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_inc_residentes_residente
  ON public.crm_incidencias_residentes (usuario_servicio_id);

INSERT INTO public.crm_incidencias_residentes (incidencia_id, usuario_servicio_id)
SELECT id, usuario_servicio_id
FROM public.crm_incidencias
WHERE usuario_servicio_id IS NOT NULL
ON CONFLICT (incidencia_id, usuario_servicio_id) DO NOTHING;

ALTER TABLE public.crm_incidencias_residentes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.crm_incidencias_residentes FROM anon, authenticated;
GRANT SELECT ON public.crm_incidencias_residentes TO authenticated;

DROP POLICY IF EXISTS "crm_inc_residentes_select_visible" ON public.crm_incidencias_residentes;
CREATE POLICY "crm_inc_residentes_select_visible"
ON public.crm_incidencias_residentes FOR SELECT
TO authenticated
USING (public.crm_puede_ver_residente(usuario_servicio_id));

DROP POLICY IF EXISTS "crm_inc_residentes_insert_blocked" ON public.crm_incidencias_residentes;
CREATE POLICY "crm_inc_residentes_insert_blocked"
ON public.crm_incidencias_residentes FOR INSERT
TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS "crm_inc_residentes_update_blocked" ON public.crm_incidencias_residentes;
CREATE POLICY "crm_inc_residentes_update_blocked"
ON public.crm_incidencias_residentes FOR UPDATE
TO authenticated
USING (false)
WITH CHECK (false);

DROP POLICY IF EXISTS "crm_inc_residentes_delete_blocked" ON public.crm_incidencias_residentes;
CREATE POLICY "crm_inc_residentes_delete_blocked"
ON public.crm_incidencias_residentes FOR DELETE
TO authenticated
USING (false);

REVOKE INSERT, UPDATE ON public.crm_incidencias FROM authenticated;
GRANT SELECT ON public.crm_incidencias TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_crear_incidencia(
  p_residente_ids uuid[],
  p_centro_id uuid,
  p_titulo text,
  p_descripcion text,
  p_resolucion text,
  p_estado text,
  p_prioridad text,
  p_pin text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_incidencia_id uuid;
  v_pin_id uuid;
  v_pin_nombre text;
  v_pin_email text;
  v_residente_id uuid;
  v_nombre text;
  v_residente_nombres text[];
  v_total integer;
  v_distintos integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN RAISE EXCEPTION 'PIN_REQUIRED'; END IF;
  IF p_titulo IS NULL OR btrim(p_titulo) = '' THEN RAISE EXCEPTION 'TITLE_REQUIRED'; END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('pendiente', 'urgente', 'resuelta') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('normal', 'alta') THEN RAISE EXCEPTION 'INVALID_PRIORITY'; END IF;

  SELECT v.id, v.nombre, COALESCE(up.email, '')
  INTO v_pin_id, v_pin_nombre, v_pin_email
  FROM public.validate_vehicle_pin(btrim(p_pin)) v
  LEFT JOIN public.user_profiles up ON up.id = v.id
  LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;

  v_total := COALESCE(cardinality(p_residente_ids), 0);
  IF v_total = 0 OR v_total > 100 THEN RAISE EXCEPTION 'INVALID_RESIDENTS'; END IF;
  SELECT count(DISTINCT value)::integer INTO v_distintos FROM unnest(p_residente_ids) AS value;
  IF v_distintos <> v_total THEN RAISE EXCEPTION 'DUPLICATE_RESIDENTS'; END IF;

  IF p_centro_id IS NOT NULL
     AND NOT public.crm_es_gestor()
     AND NOT EXISTS (
       SELECT 1 FROM public.crm_usuario_centros ucc
       WHERE ucc.user_id = auth.uid() AND ucc.centro_id = p_centro_id
     ) THEN
    RAISE EXCEPTION 'CENTER_NOT_ALLOWED';
  END IF;

  FOREACH v_residente_id IN ARRAY p_residente_ids LOOP
    IF v_residente_id IS NULL OR NOT public.crm_puede_ver_residente(v_residente_id) THEN
      RAISE EXCEPTION 'RESIDENT_NOT_VISIBLE';
    END IF;
  END LOOP;

  SELECT array_agg(concat_ws(' ', us.nombre, us.apellidos) ORDER BY us.nombre)
  INTO v_residente_nombres
  FROM public.usuarios_servicios us
  WHERE us.id = ANY(p_residente_ids);

  INSERT INTO public.crm_incidencias (
    usuario_servicio_id, centro_id, titulo, descripcion, resolucion,
    estado, prioridad, fecha, fecha_resolucion, creado_por_id, creado_por_nombre, updated_at
  ) VALUES (
    p_residente_ids[1], p_centro_id, btrim(p_titulo), COALESCE(btrim(p_descripcion), ''),
    COALESCE(btrim(p_resolucion), ''), p_estado, p_prioridad, now(),
    CASE WHEN p_estado = 'resuelta' THEN now() ELSE NULL END,
    v_pin_id, v_pin_nombre, now()
  )
  RETURNING id INTO v_incidencia_id;

  INSERT INTO public.crm_incidencias_residentes (incidencia_id, usuario_servicio_id)
  SELECT v_incidencia_id, value FROM unnest(p_residente_ids) AS value;

  INSERT INTO public.audit_logs (
    evento, descripcion, autor_id, autor_nombre, autor_email,
    entidad, entidad_id, metadata
  ) VALUES (
    'incidencia_created',
    'Incidencia creada mediante PIN de intranet',
    v_pin_id, v_pin_nombre, v_pin_email,
    'crm_incidencias', v_incidencia_id::text,
    jsonb_build_object(
      'residente_nombres', v_residente_nombres,
      'residente_ids', p_residente_ids,
      'titulo', btrim(p_titulo),
      'estado', p_estado,
      'prioridad', p_prioridad,
      'sesion_usuario_id', auth.uid()
    )
  );

  RETURN v_incidencia_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_editar_incidencia(
  p_incidencia_id uuid,
  p_residente_ids uuid[],
  p_centro_id uuid,
  p_titulo text,
  p_descripcion text,
  p_resolucion text,
  p_estado text,
  p_prioridad text,
  p_pin text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_incidencia public.crm_incidencias%ROWTYPE;
  v_pin_id uuid;
  v_pin_nombre text;
  v_pin_email text;
  v_residente_id uuid;
  v_residente_nombres text[];
  v_total integer;
  v_distintos integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_incidencia_id IS NULL THEN RAISE EXCEPTION 'INCIDENT_REQUIRED'; END IF;
  IF p_pin IS NULL OR btrim(p_pin) = '' THEN RAISE EXCEPTION 'PIN_REQUIRED'; END IF;
  IF p_titulo IS NULL OR btrim(p_titulo) = '' THEN RAISE EXCEPTION 'TITLE_REQUIRED'; END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('pendiente', 'urgente', 'resuelta') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('normal', 'alta') THEN RAISE EXCEPTION 'INVALID_PRIORITY'; END IF;

  SELECT v.id, v.nombre, COALESCE(up.email, '')
  INTO v_pin_id, v_pin_nombre, v_pin_email
  FROM public.validate_vehicle_pin(btrim(p_pin)) v
  LEFT JOIN public.user_profiles up ON up.id = v.id
  LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;

  SELECT * INTO v_incidencia
  FROM public.crm_incidencias
  WHERE id = p_incidencia_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_NOT_FOUND'; END IF;
  IF NOT public.crm_puede_ver_residente(v_incidencia.usuario_servicio_id) THEN
    RAISE EXCEPTION 'INCIDENT_NOT_VISIBLE';
  END IF;

  v_total := COALESCE(cardinality(p_residente_ids), 0);
  IF v_total = 0 OR v_total > 100 THEN RAISE EXCEPTION 'INVALID_RESIDENTS'; END IF;
  SELECT count(DISTINCT value)::integer INTO v_distintos FROM unnest(p_residente_ids) AS value;
  IF v_distintos <> v_total THEN RAISE EXCEPTION 'DUPLICATE_RESIDENTS'; END IF;

  IF p_centro_id IS NOT NULL
     AND NOT public.crm_es_gestor()
     AND NOT EXISTS (
       SELECT 1 FROM public.crm_usuario_centros ucc
       WHERE ucc.user_id = auth.uid() AND ucc.centro_id = p_centro_id
     ) THEN
    RAISE EXCEPTION 'CENTER_NOT_ALLOWED';
  END IF;

  FOREACH v_residente_id IN ARRAY p_residente_ids LOOP
    IF v_residente_id IS NULL OR NOT public.crm_puede_ver_residente(v_residente_id) THEN
      RAISE EXCEPTION 'RESIDENT_NOT_VISIBLE';
    END IF;
  END LOOP;

  SELECT array_agg(concat_ws(' ', us.nombre, us.apellidos) ORDER BY us.nombre)
  INTO v_residente_nombres
  FROM public.usuarios_servicios us
  WHERE us.id = ANY(p_residente_ids);

  UPDATE public.crm_incidencias
  SET usuario_servicio_id = p_residente_ids[1],
      centro_id = p_centro_id,
      titulo = btrim(p_titulo),
      descripcion = COALESCE(btrim(p_descripcion), ''),
      resolucion = COALESCE(btrim(p_resolucion), ''),
      estado = p_estado,
      prioridad = p_prioridad,
      fecha_resolucion = CASE WHEN p_estado = 'resuelta' THEN COALESCE(fecha_resolucion, now()) ELSE NULL END,
      updated_at = now()
  WHERE id = p_incidencia_id;

  DELETE FROM public.crm_incidencias_residentes WHERE incidencia_id = p_incidencia_id;
  INSERT INTO public.crm_incidencias_residentes (incidencia_id, usuario_servicio_id)
  SELECT p_incidencia_id, value FROM unnest(p_residente_ids) AS value;

  INSERT INTO public.audit_logs (
    evento, descripcion, autor_id, autor_nombre, autor_email,
    entidad, entidad_id, metadata
  ) VALUES (
    'incidencia_updated',
    'Incidencia editada mediante PIN de intranet',
    v_pin_id, v_pin_nombre, v_pin_email,
    'crm_incidencias', p_incidencia_id::text,
    jsonb_build_object(
      'residente_nombres', v_residente_nombres,
      'residente_ids', p_residente_ids,
      'titulo', btrim(p_titulo),
      'estado', p_estado,
      'prioridad', p_prioridad,
      'sesion_usuario_id', auth.uid()
    )
  );

  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_incidencia(uuid[], uuid, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.crm_editar_incidencia(uuid, uuid[], uuid, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_incidencia(uuid[], uuid, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.crm_editar_incidencia(uuid, uuid[], uuid, text, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_crm_residente_logs()
RETURNS TABLE (
  id uuid,
  evento text,
  descripcion text,
  autor_nombre text,
  autor_email text,
  entidad_id text,
  metadata jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.activo = true
      AND (up.role = 'admin' OR up.roles && ARRAY['admin']::text[])
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  RETURN QUERY
  SELECT l.id, l.evento, l.descripcion, l.autor_nombre, l.autor_email,
    l.entidad_id, l.metadata, l.created_at
  FROM public.audit_logs l
  WHERE (
    l.entidad = 'usuarios_servicios'
    AND l.evento IN ('residente_deleted', 'residente_restored', 'residente_status_changed', 'tratamiento_tomas_confirmadas')
  ) OR (
    l.entidad = 'crm_incidencias'
    AND l.evento IN ('incidencia_created', 'incidencia_updated')
  )
  ORDER BY l.created_at DESC
  LIMIT 500;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_crm_residente_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_residente_logs() TO authenticated;
