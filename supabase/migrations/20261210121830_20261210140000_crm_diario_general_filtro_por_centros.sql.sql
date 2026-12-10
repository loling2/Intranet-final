/*
# Diario general: centro de cada nota + visibilidad por centros asignados

## Propósito
Cada anotación del Diario general queda vinculada al centro de trabajo de quien la
crea, y cada persona solo ve las notas de su centro o sus centros asignados.
Los gestores (admin, rrhh, supervisor, coordinador) siguen viendo todos los centros.

## 1. Tabla `crm_diario_general_notas`
- Nueva columna `centro_id` (uuid, nullable, FK -> centros.id ON DELETE SET NULL).
  Nullable porque el usuario puede no tener ningún centro asignado.
- Índice sobre `centro_id` para filtrar rápido.
- No se modifica ni borra ninguna columna ni dato existente.

## 2. Función `crm_crear_nota_diario_generico` (recreada)
- Igual que antes (PIN validado en servidor, puesto detectado) y además resuelve el
  centro del autor en servidor: primero el centro del empleado en `empleados.centro_id`,
  si no el primero de `crm_usuario_centros`. Nunca se acepta el centro desde el navegador.

## 3. Seguridad
- Nueva política SELECT: gestores ven todo; el resto ve las notas de sus centros
  asignados y las notas sin centro (para no ocultar registros existentes).
- INSERT/UPDATE/DELETE siguen denegados: la escritura es exclusivamente por la función.
- Se mantiene el GRANT SELECT a authenticated.
*/

DO $$ BEGIN
  ALTER TABLE public.crm_diario_general_notas
    ADD COLUMN centro_id uuid REFERENCES public.centros(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_column THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_crm_diario_general_notas_centro
  ON public.crm_diario_general_notas (centro_id);

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario_generico(
  p_fecha date,
  p_contenido text,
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
  v_puesto text;
  v_centro_id uuid;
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

  -- Centro del autor resuelto en servidor, nunca desde el cliente
  SELECT e.centro_id INTO v_centro_id
  FROM empleados e
  WHERE e.user_id = v_user AND e.centro_id IS NOT NULL
  LIMIT 1;
  IF v_centro_id IS NULL THEN
    SELECT uc.centro_id INTO v_centro_id
    FROM crm_usuario_centros uc
    WHERE uc.user_id = v_user
    ORDER BY uc.created_at
    LIMIT 1;
  END IF;

  INSERT INTO crm_diario_general_notas (fecha, puesto, contenido, autor_id, autor_nombre, centro_id)
  VALUES (p_fecha, v_puesto, btrim(p_contenido), v_user, COALESCE(v_nombre, ''), v_centro_id);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text) TO authenticated;

DROP POLICY IF EXISTS "crm_diario_general_notas_select_autenticados" ON crm_diario_general_notas;
CREATE POLICY "crm_diario_general_notas_select_por_centros" ON crm_diario_general_notas
FOR SELECT
TO authenticated
USING (
  crm_es_gestor()
  OR centro_id IS NULL
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros uc
    WHERE uc.user_id = auth.uid() AND uc.centro_id = crm_diario_general_notas.centro_id
  )
);
