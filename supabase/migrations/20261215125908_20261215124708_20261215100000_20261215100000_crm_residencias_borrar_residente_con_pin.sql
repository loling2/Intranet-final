-- Corrección del borrado de expedientes de CRM-Residencias (v2)
-- ==========================================================================
-- PROBLEMA
-- Al confirmar el borrado de un expediente con PIN, la operación fallaba
-- siempre con error de clave ajena (23503) sobre crm_residencias_logs:
--   * El trigger AFTER DELETE (crm_residencias_registrar_log) inserta el log
--     con residente_id = OLD.id, pero la fila del residente YA se ha borrado,
--     por lo que el INSERT viola crm_residencias_logs_residente_id_fkey y
--     cancela toda la transacción (el borrado falla).
--   * Además, el RPC crm_residencias_borrar_residente insertaba manualmente
--     otro log 'residente_deleted', duplicando la entrada del trigger.
--
-- SOLUCIÓN
--   1. crm_residencias_registrar_log(): en DELETE se guarda el log con
--      residente_id = NULL; el id y el nombre del residente borrado quedan
--      en metadata->>'residente_id' y metadata->>'residente_nombre'.
--      INSERT/UPDATE siguen guardando el id real.
--   2. crm_residencias_borrar_residente(): se elimina el INSERT manual de log
--      que el trigger ya hace.
--
-- IDEMPOTENCIA: CREATE OR REPLACE de ambas funciones.
-- Requiere la migración 20261207003435_20261207180000_... (trigger ya creado,
-- aquí no se toca). Sin BEGIN/COMMIT. 2026-12-15.
-- ==========================================================================

CREATE OR REPLACE FUNCTION public.crm_residencias_registrar_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $function$
DECLARE
v_residente record;
v_actor record;
v_evento text;
v_descripcion text;
v_residente_id uuid;
BEGIN
IF TG_OP = 'DELETE' THEN
v_residente := OLD;
v_evento := 'residente_deleted';
v_descripcion := 'Expediente de residente eliminado';
ELSIF TG_OP = 'INSERT' THEN
v_residente := NEW;
v_residente_id := NEW.id;
v_evento := 'residente_created';
v_descripcion := 'Expediente de residente creado';
ELSE
v_residente := NEW;
v_residente_id := NEW.id;
v_evento := CASE WHEN OLD.activo IS DISTINCT FROM NEW.activo THEN 'residente_status_changed' ELSE 'residente_updated' END;
v_descripcion := CASE WHEN OLD.activo IS DISTINCT FROM NEW.activo
THEN CASE WHEN NEW.activo THEN 'Residente activado' ELSE 'Residente marcado como inactivo' END
ELSE 'Expediente de residente actualizado' END;
END IF;

SELECT id, nombre, email INTO v_actor
FROM public.user_profiles
WHERE id = auth.uid();

INSERT INTO public.crm_residencias_logs (
residente_id, evento, descripcion, autor_id, autor_nombre, autor_email, metadata
) VALUES (
v_residente_id,
v_evento,
v_descripcion,
auth.uid(),
COALESCE(v_actor.nombre, ''),
COALESCE(v_actor.email, ''),
jsonb_build_object(
'residente_id', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE v_residente.id END,
'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
'centro_id', v_residente.centro_id,
'activo', v_residente.activo
)
);

IF TG_OP = 'DELETE' THEN
RETURN OLD;
END IF;
RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.crm_residencias_borrar_residente(p_residente_id uuid, p_pin text)
RETURNS TABLE(success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_session_user_id uuid := auth.uid();
v_pin_user_id uuid;
v_pin_nombre text;
v_residente public.crm_residencias_residentes;
BEGIN
IF v_session_user_id IS NULL THEN
RETURN QUERY SELECT false, 'AUTH_REQUIRED';
RETURN;
END IF;

IF NOT (
public.crm_residencias_es_admin_o_rrhh()
OR public.crm_residencias_tiene_permiso('residentes', 'borrar')
OR EXISTS (
SELECT 1
FROM public.user_profiles up
WHERE up.id = v_session_user_id
AND up.activo = true
AND (up.role = 'crm_residencias' OR 'crm_residencias' = ANY (COALESCE(up.roles, ARRAY[]::text[])))
)
) THEN
RETURN QUERY SELECT false, 'NOT_AUTHORIZED';
RETURN;
END IF;

SELECT vp.id, vp.nombre
INTO v_pin_user_id, v_pin_nombre
FROM public.validate_vehicle_pin(btrim(coalesce(p_pin, ''))) vp
LIMIT 1;

IF v_pin_user_id IS NULL OR nullif(btrim(coalesce(v_pin_nombre, '')), '') IS NULL THEN
RETURN QUERY SELECT false, 'PIN_INCORRECTO';
RETURN;
END IF;

SELECT r.*
INTO v_residente
FROM public.crm_residencias_residentes r
WHERE r.id = p_residente_id;

IF NOT FOUND THEN
RETURN QUERY SELECT false, 'RESIDENT_NOT_FOUND';
RETURN;
END IF;

-- El trigger AFTER DELETE ya registra el log 'residente_deleted' con el
-- titular del PIN como autor (auth.uid()); no se inserta aquí para no duplicar.

DELETE FROM public.crm_residencias_residentes
WHERE id = p_residente_id;

RETURN QUERY SELECT true, 'OK';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_borrar_residente(uuid, text) TO authenticated;