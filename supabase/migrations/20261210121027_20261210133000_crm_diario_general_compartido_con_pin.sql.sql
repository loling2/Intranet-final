/*
# Diario general compartido con validación de PIN

## Resumen
Crea el Diario general del CRM, independiente de residentes. El Diario muestra
anotaciones compartidas por fecha y cada usuario puede registrar una anotación
después de confirmar su PIN.

## 1. Nueva tabla `crm_diario_general_notas`
- `id`: identificador único de la anotación.
- `fecha`: día al que pertenece la anotación.
- `puesto`: puesto de trabajo del autor, detectado en el servidor.
- `contenido`: texto de la anotación.
- `autor_id`: usuario autenticado que la registra.
- `autor_nombre`: nombre mostrado del autor.
- `created_at` y `updated_at`: fechas de creación y actualización.

## 2. Seguridad
- RLS activada para impedir accesos no autorizados.
- Los usuarios autenticados solo tienen permiso de lectura directa.
- Las escrituras se realizan exclusivamente mediante la función protegida
  `crm_crear_nota_diario_generico`, que valida el usuario, el PIN y el contenido.
- El actor, el nombre y el puesto se obtienen del usuario autenticado y no del
  navegador.
- La función usa `SECURITY DEFINER` con `search_path` fijado y solo puede ser
  ejecutada por usuarios autenticados.

## 3. Compatibilidad
- No se modifica ni elimina `crm_diario_notas` ni ninguna nota existente del
  Diario vinculado a residentes.
- La nueva tabla se utiliza únicamente para el Diario general.
*/

CREATE TABLE IF NOT EXISTS crm_diario_general_notas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha date NOT NULL,
  puesto text NOT NULL DEFAULT '',
  contenido text NOT NULL,
  autor_id uuid NOT NULL DEFAULT auth.uid(),
  autor_nombre text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_diario_general_notas_fecha
  ON crm_diario_general_notas (fecha DESC, created_at DESC);

ALTER TABLE crm_diario_general_notas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON crm_diario_general_notas TO authenticated;

DROP POLICY IF EXISTS "crm_diario_general_notas_select_autenticados" ON crm_diario_general_notas;
CREATE POLICY "crm_diario_general_notas_select_autenticados"
ON crm_diario_general_notas FOR SELECT
TO authenticated
USING (true);

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario_generico(
  p_fecha date,
  p_contenido text,
  p_pin text
)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_nombre text;
  v_puesto text;
BEGIN
  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RETURN QUERY SELECT false, 'PIN_REQUIRED';
    RETURN;
  END IF;

  IF p_fecha IS NULL THEN
    RETURN QUERY SELECT false, 'FECHA_REQUIRED';
    RETURN;
  END IF;

  IF p_contenido IS NULL OR btrim(p_contenido) = '' THEN
    RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM user_profiles
    WHERE id = v_user
      AND NULLIF(btrim(pin), '') IS NOT NULL
      AND btrim(pin) = btrim(p_pin)
  ) THEN
    RETURN QUERY SELECT false, 'PIN_INVALID';
    RETURN;
  END IF;

  SELECT
    up.nombre,
    COALESCE(
      NULLIF(btrim((SELECT e.puesto FROM empleados e WHERE e.user_id = v_user LIMIT 1)), ''),
      NULLIF(btrim(up.profesion), ''),
      ''
    )
  INTO v_nombre, v_puesto
  FROM user_profiles up
  WHERE up.id = v_user;

  INSERT INTO crm_diario_general_notas
    (fecha, puesto, contenido, autor_id, autor_nombre)
  VALUES
    (p_fecha, COALESCE(v_puesto, ''), btrim(p_contenido), v_user, COALESCE(v_nombre, ''));

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text) TO authenticated;