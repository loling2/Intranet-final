/*
# Tipos y filtros para el Diario general

## Propósito
Añade una clasificación obligatoria a cada anotación del Diario general para poder
separar Varios, Comportamiento, Actividad interna y Actividad externa.

## 1. Datos existentes y nueva columna
- Se añade `tipo` a `crm_diario_general_notas`.
- Las anotaciones anteriores se mantienen y se clasifican como `Varios`.
- La columna queda obligatoria, con valor predeterminado `Varios`, y solo admite
  los cuatro tipos oficiales.
- No se elimina ni se modifica el contenido de ninguna anotación existente.

## 2. Función de guardado
- Se recrea `crm_crear_nota_diario_generico` para recibir el tipo elegido.
- El servidor valida que el tipo pertenece al catálogo oficial antes de guardar.
- Se mantienen la validación del PIN, el autor, el puesto y el centro asignado.
- Los errores de tipo se devuelven como `TIPO_REQUIRED` o `TIPO_INVALID`.

## 3. Seguridad
- La escritura sigue realizándose únicamente mediante una función `SECURITY DEFINER`.
- La función obtiene el usuario autenticado desde `auth.uid()` y mantiene un
  `search_path` fijo.
- Se revoca el acceso público y anónimo y se concede solo a usuarios autenticados.
- No se crean ni eliminan tablas, y no se borran datos.
*/

DO $$
BEGIN
  ALTER TABLE public.crm_diario_general_notas
    ADD COLUMN tipo text DEFAULT 'Varios';
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

UPDATE public.crm_diario_general_notas
SET tipo = 'Varios'
WHERE tipo IS NULL OR btrim(tipo) = '';

ALTER TABLE public.crm_diario_general_notas
  ALTER COLUMN tipo SET DEFAULT 'Varios';

ALTER TABLE public.crm_diario_general_notas
  ALTER COLUMN tipo SET NOT NULL;

DO $$
BEGIN
  ALTER TABLE public.crm_diario_general_notas
    ADD CONSTRAINT crm_diario_general_notas_tipo_check
    CHECK (tipo IN ('Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DROP FUNCTION IF EXISTS public.crm_crear_nota_diario_generico(date, text, text, uuid);
DROP FUNCTION IF EXISTS public.crm_crear_nota_diario_generico(date, text, text);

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

  IF p_tipo NOT IN ('Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa') THEN
    RETURN QUERY SELECT false, 'TIPO_INVALID'::text;
    RETURN;
  END IF;

  IF p_centro_id IS NULL THEN
    RETURN QUERY SELECT false, 'CENTRO_REQUIRED'::text;
    RETURN;
  END IF;

  IF NOT crm_es_gestor()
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
