/*
# Diario del residente: notas compartidas por día con validación de PIN

## Resumen
Nueva pestaña "Diario" en la ficha del residente. Muestra un calendario del mes
a la izquierda y, al pulsar un día, las anotaciones de ese día a la derecha.
Las anotaciones las ven TODOS los usuarios con acceso a la ficha (no se filtran
por profesión) y para guardar una nota nueva SIEMPRE se exige el PIN del propio
usuario, validado en el servidor.

## 1. Nueva tabla `crm_diario_notas`
- `id` (uuid, PK, por defecto gen_random_uuid()).
- `usuario_servicio_id` (uuid, NOT NULL, FK a `usuarios_servicios`, borrado en cascada): residente.
- `fecha` (date, NOT NULL): día de la anotación.
- `puesto` (text, NOT NULL, por defecto ''): puesto de trabajo del autor, tomado
  automáticamente de `empleados.puesto` (o `user_profiles.profesion`) en el servidor.
- `contenido` (text, NOT NULL): texto de la nota.
- `autor_id` (uuid, NOT NULL, por defecto auth.uid()): usuario que escribió la nota.
- `autor_nombre` (text): nombre del autor para mostrarlo en la tarjeta.
- `created_at` / `updated_at` (timestamptz).
- Índice `(usuario_servicio_id, fecha DESC)` para el calendario.

## 2. Seguridad
- RLS activada. Única política: SELECT para `authenticated` sin filtro (las notas
  son compartidas entre profesionales, nunca para `anon`).
- NO se concede INSERT/UPDATE/DELETE a los roles cliente: toda escritura pasa por
  la función `crm_crear_nota_diario`, que valida el PIN en el servidor.
- Nueva función `crm_crear_nota_diario(p_usuario_servicio_id, p_fecha, p_contenido, p_pin)`:
  - Actor deducido SIEMPRE de `auth.uid()` (nunca de parámetros del navegador).
  - Valida PIN contra `user_profiles.pin` del propio usuario (PIN activo).
  - Toma el puesto de `empleados.puesto` del usuario y su nombre de `user_profiles`.
  - Devuelve `success`/`error_code` (NOT_AUTHORIZED, PIN_REQUIRED, PIN_INVALID,
    CONTENIDO_REQUIRED, RESIDENT_NOT_FOUND) para mensajes claros en pantalla.
  - SECURITY DEFINER con `search_path` fijado a `public`.
- Se revoca EXECUTE a PUBLIC y anon y se concede solo a `authenticated`.

## 3. Notas
- Idempotente: `CREATE TABLE IF NOT EXISTS`, `DROP POLICY IF EXISTS`,
  `CREATE OR REPLACE FUNCTION`.
- No se tocan tablas ni funciones existentes (`crm_notas`, `crm_notas_profesion`,
  `crm_seguimiento_diario` quedan intactos).
*/

CREATE TABLE IF NOT EXISTS crm_diario_notas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_servicio_id uuid NOT NULL REFERENCES usuarios_servicios(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  puesto text NOT NULL DEFAULT '',
  contenido text NOT NULL,
  autor_id uuid NOT NULL DEFAULT auth.uid(),
  autor_nombre text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_diario_notas_usuario_fecha
  ON crm_diario_notas (usuario_servicio_id, fecha DESC);

ALTER TABLE crm_diario_notas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON crm_diario_notas TO authenticated;

DROP POLICY IF EXISTS "crm_diario_notas_select_autenticados" ON crm_diario_notas;
CREATE POLICY "crm_diario_notas_select_autenticados"
ON crm_diario_notas FOR SELECT
TO authenticated
USING (true);

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario(
  p_usuario_servicio_id uuid,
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

  IF p_contenido IS NULL OR btrim(p_contenido) = '' THEN
    RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_user
      AND pin IS NOT NULL
      AND pin <> ''
      AND pin = btrim(p_pin)
  ) THEN
    RETURN QUERY SELECT false, 'PIN_INVALID';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM usuarios_servicios WHERE id = p_usuario_servicio_id
  ) THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
    RETURN;
  END IF;

  SELECT up.nombre INTO v_nombre
  FROM user_profiles up
  WHERE up.id = v_user;

  SELECT COALESCE(
    NULLIF((SELECT e.puesto FROM empleados e WHERE e.user_id = v_user LIMIT 1), ''),
    NULLIF(up.profesion, ''),
    ''
  ) INTO v_puesto
  FROM user_profiles up
  WHERE up.id = v_user;

  INSERT INTO crm_diario_notas
    (usuario_servicio_id, fecha, puesto, contenido, autor_id, autor_nombre)
  VALUES
    (p_usuario_servicio_id, p_fecha, v_puesto, btrim(p_contenido), v_user, COALESCE(v_nombre, ''));

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario(uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario(uuid, date, text, text) TO authenticated;
