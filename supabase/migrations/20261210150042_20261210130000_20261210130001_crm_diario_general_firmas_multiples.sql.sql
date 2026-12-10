/*
# Diario general: firmas adicionales por anotación ("añadir asignación")

## Propósito
Una anotación del Diario general puede necesitar la firma de varias personas.
Se añade un registro de firmas: cada persona adicional confirma con SU PIN y su
nombre se añade junto al autor original de la anotación.

## 1. Nueva tabla `crm_diario_general_nota_firmas`
- `id`: identificador de la firma.
- `nota_id`: anotación firmada (FK -> crm_diario_general_notas, ON DELETE CASCADE,
  para que las firmas desaparezcan con su nota sin dejar huérfanos).
- `autor_id`: usuario autenticado que firma (deducido SIEMPRE de la sesión).
- `autor_nombre`: nombre mostrado del firmante.
- `created_at`: momento de la firma.
- Índice único por (nota_id, autor_id): la misma persona no puede firmar dos veces.

## 2. Nueva función `crm_firmar_nota_diario(p_nota_id, p_pin)`
- SECURITY DEFINER con `search_path` fijado a `public`.
- El firmante se deduce de `auth.uid()`, nunca de parámetros del navegador.
- Valida: sesión iniciada (NOT_AUTHORIZED), PIN presente (PIN_REQUIRED),
  PIN contra `user_profiles.pin` del propio usuario (PIN_INVALID), que la nota
  exista y sea visible para el llamante según sus centros asignados
  (NOTA_INVALID, con la misma regla que la lectura de notas: gestores ven todo,
  el resto ve su centro o notas sin centro) y que no la haya firmado ya (DUPLICADO).
- Devuelve `success`/`error_code` para mensajes claros en pantalla.
- No modifica ni borra notas ni firmas existentes: solo inserta firmas nuevas.

## 3. Seguridad
- RLS activada en la nueva tabla: lectura solo para autenticados y solo de las
  firmas cuyas notas son visibles para el llamante (misma regla por centros).
- Sin INSERT/UPDATE/DELETE directo para los roles cliente: toda firma pasa por
  la función, que valida el PIN en el servidor.
- Se revoca EXECUTE a PUBLIC y anon y se concede solo a `authenticated`.
*/

CREATE TABLE IF NOT EXISTS public.crm_diario_general_nota_firmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nota_id uuid NOT NULL REFERENCES public.crm_diario_general_notas(id) ON DELETE CASCADE,
  autor_id uuid NOT NULL DEFAULT auth.uid(),
  autor_nombre text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_diario_nota_firmas_nota_autor
  ON public.crm_diario_general_nota_firmas (nota_id, autor_id);

CREATE INDEX IF NOT EXISTS idx_crm_diario_nota_firmas_nota
  ON public.crm_diario_general_nota_firmas (nota_id);

ALTER TABLE public.crm_diario_general_nota_firmas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.crm_diario_general_nota_firmas TO authenticated;

DROP POLICY IF EXISTS "crm_diario_nota_firmas_select" ON public.crm_diario_general_nota_firmas;
CREATE POLICY "crm_diario_nota_firmas_select_por_centros"
ON public.crm_diario_general_nota_firmas
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.crm_diario_general_notas n
    WHERE n.id = crm_diario_general_nota_firmas.nota_id
      AND (
        public.crm_es_gestor()
        OR n.centro_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.crm_usuario_centros uc
          WHERE uc.user_id = auth.uid() AND uc.centro_id = n.centro_id
        )
      )
  )
);

DROP FUNCTION IF EXISTS public.crm_firmar_nota_diario(uuid, text);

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

  IF NOT EXISTS (
    SELECT 1
    FROM public.crm_diario_general_notas n
    WHERE n.id = p_nota_id
      AND (
        public.crm_es_gestor()
        OR n.centro_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.crm_usuario_centros uc
          WHERE uc.user_id = v_user AND uc.centro_id = n.centro_id
        )
      )
  ) THEN
    RETURN QUERY SELECT false, 'NOTA_INVALID'::text;
    RETURN;
  END IF;

  SELECT NULLIF(btrim(pin), '') INTO v_pin_bd
  FROM user_profiles WHERE id = v_user;
  IF v_pin_bd IS NULL OR btrim(p_pin) <> v_pin_bd THEN
    RETURN QUERY SELECT false, 'PIN_INVALID'::text;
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
