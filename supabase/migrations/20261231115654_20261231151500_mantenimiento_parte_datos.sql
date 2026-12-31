/*
# Guardar los datos completos del parte de mantenimiento

1. Objetivo
- Permitir que un parte de mantenimiento conserve la información del modelo
  en papel: trabajador, observaciones generales y actividades realizadas.
- Cada actividad puede guardar fecha, centro/cliente/ubicación, horas, importe
  de material, lugar de compra, observaciones, tipo de trabajo y descripción.

2. Tablas y columnas
- `mantenimiento_incidencias`
- Nueva columna `parte_datos` de tipo `jsonb`, con un objeto estructurado y un
  valor vacío por defecto para mantener compatibles las incidencias existentes.
- No se modifican las tablas de incidencias de residentes.

3. Funciones modificadas
- Se añade la variante `mantenimiento_crear_incidencia(uuid, text, text, jsonb)`
  para guardar el parte completo junto con la creación y su trazabilidad.
- La variante anterior de tres parámetros se mantiene como compatibilidad para
  las llamadas existentes y guarda un parte vacío.

4. Seguridad
- La creación sigue validando autenticación, centro autorizado y PIN en el
  servidor.
- La columna se escribe únicamente desde la función SECURITY DEFINER; no se
  conceden escrituras directas sobre la tabla.
- Se limita el tamaño del documento recibido para evitar cargas excesivas.

5. Datos y compatibilidad
- No se eliminan filas ni columnas.
- Las incidencias existentes conservan toda su información y reciben `{}` como
  valor de parte si no tenían datos estructurados.
- La migración es idempotente.
*/

ALTER TABLE public.mantenimiento_incidencias
  ADD COLUMN IF NOT EXISTS parte_datos jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.mantenimiento_crear_incidencia(
  p_centro_id uuid,
  p_descripcion text,
  p_pin text,
  p_parte_datos jsonb
)
RETURNS TABLE(incidencia_id uuid, numero text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_nombre text;
  v_pin_id uuid;
  v_pin_nombre text;
  v_id uuid;
  v_numero text;
  v_parte_datos jsonb := COALESCE(p_parte_datos, '{}'::jsonb);
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_centro_id IS NULL THEN RAISE EXCEPTION 'CENTER_REQUIRED'; END IF;
  IF nullif(btrim(coalesce(p_descripcion, '')), '') IS NULL THEN RAISE EXCEPTION 'DESCRIPTION_REQUIRED'; END IF;
  IF jsonb_typeof(v_parte_datos) <> 'object' THEN RAISE EXCEPTION 'PART_DATA_INVALID'; END IF;
  IF octet_length(v_parte_datos::text) > 100000 THEN RAISE EXCEPTION 'PART_DATA_TOO_LARGE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM centros c WHERE c.id = p_centro_id) THEN RAISE EXCEPTION 'CENTER_NOT_FOUND'; END IF;
  IF NOT (crm_es_gestor() OR EXISTS (SELECT 1 FROM crm_usuario_centros ucc WHERE ucc.user_id = v_actor_id AND ucc.centro_id = p_centro_id)) THEN
    RAISE EXCEPTION 'CENTER_NOT_AUTHORIZED';
  END IF;

  SELECT vp.id, vp.nombre INTO v_pin_id, v_pin_nombre
  FROM validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp LIMIT 1;
  IF v_pin_id IS NULL THEN RAISE EXCEPTION 'PIN_INVALID'; END IF;

  SELECT COALESCE(NULLIF(btrim(up.nombre), ''), 'Usuario') INTO v_actor_nombre
  FROM user_profiles up WHERE up.id = v_actor_id;
  v_actor_nombre := COALESCE(v_actor_nombre, 'Usuario');

  INSERT INTO mantenimiento_incidencias (centro_id, descripcion, parte_datos, creado_por_id, creado_por_nombre, creado_con_pin_id, creado_con_pin_nombre)
  VALUES (p_centro_id, btrim(p_descripcion), v_parte_datos, v_actor_id, v_actor_nombre, v_pin_id, btrim(v_pin_nombre))
  RETURNING id, mantenimiento_incidencias.numero INTO v_id, v_numero;

  INSERT INTO mantenimiento_incidencia_historial (incidencia_id, tipo, estado_nuevo, descripcion, actor_id, actor_nombre, pin_id, pin_nombre)
  VALUES (v_id, 'creacion', 'pendiente', 'Incidencia creada', v_actor_id, v_actor_nombre, v_pin_id, btrim(v_pin_nombre));

  RETURN QUERY SELECT v_id, v_numero;
END;
$$;

CREATE OR REPLACE FUNCTION public.mantenimiento_crear_incidencia(
  p_centro_id uuid,
  p_descripcion text,
  p_pin text
)
RETURNS TABLE(incidencia_id uuid, numero text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM public.mantenimiento_crear_incidencia(p_centro_id, p_descripcion, p_pin, '{}'::jsonb);
$$;

REVOKE EXECUTE ON FUNCTION public.mantenimiento_crear_incidencia(uuid, text, text, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mantenimiento_crear_incidencia(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mantenimiento_crear_incidencia(uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mantenimiento_crear_incidencia(uuid, text, text) TO authenticated;
