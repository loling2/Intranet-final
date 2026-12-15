/*
# Añadir el tipo Enfermería al Diario general

## Propósito
Añade «Enfermería» como clasificación oficial de las anotaciones del Diario general,
junto a Varios, Comportamiento, Actividad interna y Actividad externa.

## 1. Datos modificados
- Se amplía la restricción de `crm_diario_general_notas.tipo` para aceptar el valor
  `Enfermería`.
- Las anotaciones existentes no cambian y conservan su clasificación actual.

## 2. Función de guardado
- Se recrea `crm_crear_nota_diario_generico(date, text, text, uuid, text)` para
  validar y guardar también el tipo `Enfermería`.
- Se mantienen las validaciones actuales de sesión, PIN, centro, contenido y autor.

## 3. Seguridad
- La escritura continúa realizándose únicamente mediante la función SECURITY DEFINER.
- Se mantiene `search_path` fijado.
- Solo usuarios autenticados pueden ejecutar la función; PUBLIC y anon no tienen acceso.
- No se crean tablas ni se eliminan datos.
*/

ALTER TABLE public.crm_diario_general_notas
  DROP CONSTRAINT IF EXISTS crm_diario_general_notas_tipo_check;

ALTER TABLE public.crm_diario_general_notas
  ADD CONSTRAINT crm_diario_general_notas_tipo_check
  CHECK (tipo IN ('Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa', 'Enfermería'));

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario_generico(
  p_fecha date,
  p_contenido text,
  p_pin text,
  p_centro_id uuid,
  p_tipo text
)
RETURNS TABLE (success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid;
  v_pin_bd text;
  v_nombre text;
  v_puesto text;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED'::text;
    RETURN;
  END IF;

  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RETURN QUERY SELECT false, 'PIN_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_fecha IS NULL THEN
    RETURN QUERY SELECT false, 'FECHA_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_contenido IS NULL OR btrim(p_contenido) = '' THEN
    RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_tipo IS NULL OR btrim(p_tipo) = '' THEN
    RETURN QUERY SELECT false, 'TIPO_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_tipo NOT IN ('Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa', 'Enfermería') THEN
    RETURN QUERY SELECT false, 'TIPO_INVALID'::text;
    RETURN;
  END IF;

  IF p_centro_id IS NULL THEN
    RETURN QUERY SELECT false, 'CENTRO_REQUIRED'::text;
    RETURN;
  END IF;

  IF NOT is_admin_or_rrhh()
     AND NOT EXISTS (
       SELECT 1
       FROM crm_usuario_centros uc
       WHERE uc.user_id = v_user AND uc.centro_id = p_centro_id
     ) THEN
    RETURN QUERY SELECT false, 'CENTRO_INVALID'::text;
    RETURN;
  END IF;

  SELECT NULLIF(btrim(pin), '') INTO v_pin_bd
  FROM user_profiles
  WHERE id = v_user;

  IF v_pin_bd IS NULL OR btrim(p_pin) <> v_pin_bd THEN
    RETURN QUERY SELECT false, 'PIN_INVALID'::text;
    RETURN;
  END IF;

  SELECT up.nombre,
         COALESCE(
           NULLIF(btrim((SELECT e.puesto FROM empleados e WHERE e.user_id = v_user LIMIT 1)), ''),
           NULLIF(btrim(up.profesion), ''), ''
         )
  INTO v_nombre, v_puesto
  FROM user_profiles up
  WHERE up.id = v_user;

  INSERT INTO public.crm_diario_general_notas
    (fecha, puesto, contenido, autor_id, autor_nombre, centro_id, tipo)
  VALUES
    (p_fecha, v_puesto, btrim(p_contenido), v_user, COALESCE(v_nombre, ''), p_centro_id, p_tipo);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid, text) TO authenticated;