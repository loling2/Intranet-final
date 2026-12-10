/*
# Evitar repetir al autor original en las asignaciones del Diario

## Propósito
Corrige la validación de "Añadir asignación" para que el autor que creó una
anotación no pueda volver a añadirse como firmante adicional de esa misma nota.
Las asignaciones de otras personas siguen funcionando igual.

## 1. Función actualizada
- Se recrea `crm_firmar_nota_diario(p_nota_id, p_pin)`.
- La función conserva la validación de sesión, PIN y visibilidad por centros.
- Antes de insertar, compara la persona identificada por el PIN con `autor_id`
  de la anotación original.
- Si coincide, devuelve `AUTOR_ORIGINAL` y no crea ninguna fila adicional.
- También mantiene la protección `DUPLICADO` para una firma adicional que ya
  exista.

## 2. Seguridad
- La función continúa siendo `SECURITY DEFINER` con `search_path` fijo.
- La identidad se obtiene de `auth.uid()` y el PIN se valida en el servidor.
- Se mantienen los permisos: solo `authenticated` puede ejecutar la función;
  `PUBLIC` y `anon` no tienen acceso.
- No se modifica ni elimina ninguna anotación ni firma existente.
*/

CREATE OR REPLACE FUNCTION public.crm_firmar_nota_diario(
  p_nota_id uuid,
  p_pin text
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
  v_nota_autor_id uuid;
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

  IF p_nota_id IS NULL THEN
    RETURN QUERY SELECT false, 'NOTA_INVALID'::text;
    RETURN;
  END IF;

  SELECT n.autor_id INTO v_nota_autor_id
  FROM public.crm_diario_general_notas n
  WHERE n.id = p_nota_id
    AND (
      public.crm_es_gestor()
      OR n.centro_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.crm_usuario_centros uc
        WHERE uc.user_id = v_user AND uc.centro_id = n.centro_id
      )
    );

  IF v_nota_autor_id IS NULL THEN
    RETURN QUERY SELECT false, 'NOTA_INVALID'::text;
    RETURN;
  END IF;

  SELECT NULLIF(btrim(pin), '') INTO v_pin_bd
  FROM user_profiles WHERE id = v_user;
  IF v_pin_bd IS NULL OR btrim(p_pin) <> v_pin_bd THEN
    RETURN QUERY SELECT false, 'PIN_INVALID'::text;
    RETURN;
  END IF;

  IF v_nota_autor_id = v_user THEN
    RETURN QUERY SELECT false, 'AUTOR_ORIGINAL'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.crm_diario_general_nota_firmas f
    WHERE f.nota_id = p_nota_id AND f.autor_id = v_user
  ) THEN
    RETURN QUERY SELECT false, 'DUPLICADO'::text;
    RETURN;
  END IF;

  SELECT COALESCE(NULLIF(up.nombre, ''), '') INTO v_nombre
  FROM user_profiles up WHERE up.id = v_user;

  INSERT INTO public.crm_diario_general_nota_firmas (nota_id, autor_id, autor_nombre)
  VALUES (p_nota_id, v_user, v_nombre);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_firmar_nota_diario(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_firmar_nota_diario(uuid, text) TO authenticated;
