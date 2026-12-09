/*
# Fechas de alta y baja del residente (ficha CRM)

## Resumen
Añade a la ficha del residente (tabla `usuarios_servicios`) dos campos nuevos:
`fecha_alta` y `fecha_baja`. Ambos quedan vacíos por defecto.

## 1. Nuevas columnas en `usuarios_servicios`
- `fecha_alta` (date, sin valor por defecto): fecha de alta del residente.
- `fecha_baja` (date, sin valor por defecto): fecha de baja del residente.

## 2. Seguridad: la fecha de baja solo se guarda con PIN
- Se retira a `authenticated` y `anon` el permiso de actualizar directamente la
  columna `fecha_baja`. Nadie puede ponerla o quitarla con una edición normal.
- Nueva función `crm_set_fecha_baja(p_usuario_servicio_id, p_fecha_baja, p_pin)`:
  - Comprueba que quien llama tiene sesión iniciada.
  - Valida el PIN contra el perfil del propio usuario (`user_profiles.pin`, PIN
    activo). El actor se deduce siempre de la sesión, nunca de parámetros.
  - Solo lo permite a gestores (admin, rrhh, supervisor) mediante `crm_es_gestor()`.
  - Devuelve `success`/`error_code` (PIN_REQUIRED, PIN_INVALID, NOT_AUTHORIZED,
    RESIDENT_NOT_FOUND) para que la pantalla muestre mensajes claros.
- La función es SECURITY DEFINER con `search_path` fijado a `public`.
- Se revoca EXECUTE a PUBLIC y anon y se concede solo a `authenticated`.

## 3. Notas
- La fecha de alta se edita con el resto de datos personales, sin PIN.
- Idempotente: `ADD COLUMN IF NOT EXISTS` y `CREATE OR REPLACE FUNCTION`.
*/

ALTER TABLE usuarios_servicios ADD COLUMN IF NOT EXISTS fecha_alta date;
ALTER TABLE usuarios_servicios ADD COLUMN IF NOT EXISTS fecha_baja date;

REVOKE UPDATE (fecha_baja) ON usuarios_servicios FROM authenticated, anon;

CREATE OR REPLACE FUNCTION public.crm_set_fecha_baja(p_usuario_servicio_id uuid, p_fecha_baja date, p_pin text)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RETURN QUERY SELECT false, 'PIN_REQUIRED';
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

  IF NOT crm_es_gestor() THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
    RETURN;
  END IF;

  UPDATE usuarios_servicios
  SET fecha_baja = p_fecha_baja,
      updated_at = now()
  WHERE id = p_usuario_servicio_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
    RETURN;
  END IF;

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_set_fecha_baja(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_set_fecha_baja(uuid, date, text) TO authenticated;
