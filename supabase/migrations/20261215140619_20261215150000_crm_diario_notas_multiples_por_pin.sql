/*
# Diario general: guardar varias anotaciones (una por tipo) con un solo PIN

1. Resumen
- Nueva función RPC `crm_crear_notas_diario_generico` que crea VARIAS anotaciones del
  Diario general en una sola llamada, con un único PIN. El usuario puede escribir texto
  para 1, 2 o hasta 5 tipos (Varios, Comportamiento, Actividad interna, Actividad
  externa, Enfermería) y guardarlos todos juntos de forma atómica: si algo falla, no se
  guarda ninguna (sin guardados a medias).

2. Función nueva
- `crm_crear_notas_diario_generico(p_fecha date, p_tipos text[], p_contenidos text[], p_pin text, p_centro_id uuid)`
  -> TABLE(success boolean, error_code text, creadas integer)
- Parámetros paralelos: p_tipos[i] es el tipo de p_contenidos[i]. Ambos deben tener la
  misma longitud, entre 1 y 5 elementos.
- Validaciones en servidor (mismo criterio que la función individual existente):
  - Sesión autenticada (NOT_AUTHORIZED) y PIN obligatorio (PIN_REQUIRED) que debe
    coincidir con el PIN activo del propio usuario (PIN_INVALID).
  - Fecha obligatoria (FECHA_REQUIRED), centro obligatorio (CENTRO_REQUIRED) y permiso
    de centro: admin/RRHH global (is_admin_or_rrhh()) o centro asignado en
    crm_usuario_centros (CENTRO_INVALID).
  - Tipos con valores permitidos por el constraint de la tabla (TIPO_REQUIRED /
    TIPO_INVALID) y contenidos no vacíos (CONTENIDO_REQUIRED).
- El autor (autor_id, autor_nombre) y el puesto se resuelven en servidor desde la sesión
  y la tabla empleados/user_profiles; el cliente no puede falsificarlos.
- Devuelve `creadas` con el número de anotaciones insertadas.

3. Seguridad
- SECURITY DEFINER con `SET search_path TO 'public'`.
- Se revoca EXECUTE a PUBLIC y anon, y se concede solo a authenticated.
- No cambia tablas, columnas ni políticas RLS existentes.

4. Notas
- Migración idempotente (CREATE OR REPLACE). La función individual
  `crm_crear_nota_diario_generico` se conserva intacta para compatibilidad.
*/

CREATE OR REPLACE FUNCTION public.crm_crear_notas_diario_generico(
  p_fecha date,
  p_tipos text[],
  p_contenidos text[],
  p_pin text,
  p_centro_id uuid
)
RETURNS TABLE(success boolean, error_code text, creadas integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user uuid;
v_pin_bd text;
v_nombre text;
v_puesto text;
v_tipos text[];
v_contenidos text[];
v_indice integer;
v_tipo text;
v_tipo_mayus text;
BEGIN
v_user := auth.uid();
IF v_user IS NULL THEN
  RETURN QUERY SELECT false, 'NOT_AUTHORIZED'::text, 0;
  RETURN;
END IF;

IF p_pin IS NULL OR btrim(p_pin) = '' THEN
  RETURN QUERY SELECT false, 'PIN_REQUIRED'::text, 0;
  RETURN;
END IF;

IF p_fecha IS NULL THEN
  RETURN QUERY SELECT false, 'FECHA_REQUIRED'::text, 0;
  RETURN;
END IF;

IF p_centro_id IS NULL THEN
  RETURN QUERY SELECT false, 'CENTRO_REQUIRED'::text, 0;
  RETURN;
END IF;

IF NOT is_admin_or_rrhh()
AND NOT EXISTS (
  SELECT 1
  FROM crm_usuario_centros uc
  WHERE uc.user_id = v_user AND uc.centro_id = p_centro_id
) THEN
  RETURN QUERY SELECT false, 'CENTRO_INVALID'::text, 0;
  RETURN;
END IF;

SELECT NULLIF(btrim(pin), '') INTO v_pin_bd
FROM user_profiles
WHERE id = v_user;

IF v_pin_bd IS NULL OR btrim(p_pin) <> v_pin_bd THEN
  RETURN QUERY SELECT false, 'PIN_INVALID'::text, 0;
  RETURN;
END IF;

v_tipos := COALESCE(p_tipos, ARRAY[]::text[]);
v_contenidos := COALESCE(p_contenidos, ARRAY[]::text[]);

IF COALESCE(array_length(v_tipos, 1), 0) = 0
OR COALESCE(array_length(v_contenidos, 1), 0) = 0 THEN
  RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED'::text, 0;
  RETURN;
END IF;

IF array_length(v_tipos, 1) <> array_length(v_contenidos, 1)
OR array_length(v_tipos, 1) > 5 THEN
  RETURN QUERY SELECT false, 'TIPO_INVALID'::text, 0;
  RETURN;
END IF;

-- Normaliza y valida cada pareja tipo/contenido antes de insertar nada
FOR v_indice IN 1 .. array_length(v_tipos, 1) LOOP
  v_tipo := btrim(COALESCE(v_tipos[v_indice], ''));
  v_tipo_mayus := 'U' || v_tipo; -- placeholder para evitar warning de formato
  IF v_tipo = '' THEN
    RETURN QUERY SELECT false, 'TIPO_REQUIRED'::text, 0;
    RETURN;
  END IF;
  IF v_tipo NOT IN ('Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa', 'Enfermería') THEN
    RETURN QUERY SELECT false, 'TIPO_INVALID'::text, 0;
    RETURN;
  END IF;
  IF btrim(COALESCE(v_contenidos[v_indice], '')) = '' THEN
    RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED'::text, 0;
    RETURN;
  END IF;
  v_tipos[v_indice] := v_tipo;
  v_contenidos[v_indice] := btrim(v_contenidos[v_indice]);
END LOOP;

SELECT up.nombre,
  COALESCE(
    NULLIF(btrim((SELECT e.puesto FROM empleados e WHERE e.user_id = v_user LIMIT 1)), ''),
    NULLIF(btrim(up.profesion), ''), ''
)
INTO v_nombre, v_puesto
FROM user_profiles up
WHERE up.id = v_user;

-- Tipos duplicados no tienen sentido: si el cliente repite un tipo se rechaza
IF (SELECT count(DISTINCT t) FROM unnest(v_tipos) AS t) <> array_length(v_tipos, 1) THEN
  RETURN QUERY SELECT false, 'TIPO_INVALID'::text, 0;
  RETURN;
END IF;

INSERT INTO public.crm_diario_general_notas (fecha, puesto, contenido, autor_id, autor_nombre, centro_id, tipo)
SELECT p_fecha, v_puesto, v_contenidos[i], v_user, COALESCE(v_nombre, ''), p_centro_id, v_tipos[i]
FROM generate_subscripts(v_tipos, 1) AS i;

RETURN QUERY SELECT true, NULL::text, array_length(v_tipos, 1);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_notas_diario_generico(date, text[], text[], text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_notas_diario_generico(date, text[], text[], text, uuid) TO authenticated;
