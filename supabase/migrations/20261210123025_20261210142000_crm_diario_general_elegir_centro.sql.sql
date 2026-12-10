/*
# Diario general: elegir el centro al guardar

## Propósito
Permite seleccionar, al crear una anotación, cualquiera de los centros asignados
a la persona. El centro seleccionado se valida dentro de la función del servidor.

## 1. Función `crm_crear_nota_diario_generico`
- Se sustituye la versión anterior de tres parámetros por una versión con
  `p_centro_id`.
- El centro ya no se escoge automáticamente como el primero asignado.
- Admin, RRHH, supervisor y coordinador pueden elegir cualquier centro visible para
  los gestores; el resto solo puede usar un centro de `crm_usuario_centros` propio.
- Se añaden los códigos `CENTRO_REQUIRED` y `CENTRO_INVALID` para errores claros.

## 2. Datos y seguridad
- Las notas nuevas guardan el centro elegido en `crm_diario_general_notas.centro_id`.
- El autor, el nombre, el puesto y el PIN siguen resolviéndose o validándose en servidor.
- Se elimina el acceso a la función antigua de tres parámetros para evitar que pueda
  seguir guardando notas en el primer centro automáticamente.
- No se eliminan datos de ninguna tabla.
*/

DROP FUNCTION IF EXISTS public.crm_crear_nota_diario_generico(date, text, text);

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario_generico(
  p_fecha date,
  p_contenido text,
  p_pin text,
  p_centro_id uuid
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
  FROM user_profiles WHERE id = v_user;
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

  INSERT INTO crm_diario_general_notas (fecha, puesto, contenido, autor_id, autor_nombre, centro_id)
  VALUES (p_fecha, v_puesto, btrim(p_contenido), v_user, COALESCE(v_nombre, ''), p_centro_id);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid) TO authenticated;
