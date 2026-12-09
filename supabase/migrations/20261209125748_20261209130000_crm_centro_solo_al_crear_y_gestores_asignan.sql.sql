/*
# CRM: el centro se asigna solo al crear; el resto, manual desde Permisos

## Resumen
Se ajusta la lógica de permisos CRM al flujo definitivo:

1. **Al crear un empleado con usuario**: se le activa el CRM con su centro
   (esto ya funcionaba y se mantiene).
2. **Si el empleado cambia de centro en su ficha de RRHH, el CRM NO cambia**:
   se elimina la sincronización en cambios de centro. El permiso CRM del
   centro antiguo se conserva hasta que un gestor lo revise en la pestaña
   Permisos.
3. **Los gestores (admin, rrhh, supervisor, coordinador) asignan centros
   desde la pestaña Permisos**, con libertad total: pueden añadir centros
   adicionales y quitar cualquiera (un empleado puede tener varios centros y
   verá los residentes de todos).

## Funciones
- `sync_crm_usuario_centros_from_empleado()` (reemplazada): ahora solo actúa
  en INSERT de empleados (alta con centro). Ignora UPDATE y DELETE.
- `crm_admin_set_centro_usuario(p_user_id, p_centro_id, p_activo)`
  (reemplazada, misma firma): ahora autoriza a cualquier gestor CRM
  (admin, rrhh, supervisor, coordinador, vía `crm_es_gestor()`) y ya no
  protege el "centro propio": cualquier centro se puede activar o quitar.

## Seguridad
- No se crean tablas ni se modifican columnas; no se pierden datos.
- La función sigue siendo SECURITY DEFINER con `SET search_path = public`,
  autoriza al llamante vía `auth.uid()` (nunca por parámetro),
  `REVOKE EXECUTE` de PUBLIC y anon, `GRANT EXECUTE` a authenticated.
- La RLS de `crm_usuario_centros` sigue intacta (políticas de gestor vía
  `crm_puede_gestionar_permisos()`).
*/

-- 1. Sincronización solo en el alta del empleado (INSERT), no en cambios
CREATE OR REPLACE FUNCTION public.sync_crm_usuario_centros_from_empleado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.user_id IS NOT NULL AND NEW.centro_id IS NOT NULL THEN
    INSERT INTO crm_usuario_centros (user_id, centro_id)
    VALUES (NEW.user_id, NEW.centro_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sync_crm_usuario_centros ON empleados;
CREATE TRIGGER trg_sync_crm_usuario_centros
AFTER INSERT ON empleados
FOR EACH ROW EXECUTE FUNCTION sync_crm_usuario_centros_from_empleado();

-- 2. Asignación de centros abierta a gestores, sin protección del centro propio
CREATE OR REPLACE FUNCTION public.crm_admin_set_centro_usuario(
  p_user_id uuid,
  p_centro_id uuid,
  p_activo boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT crm_es_gestor() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_user_id IS NULL OR p_centro_id IS NULL OR p_activo IS NULL THEN
    RAISE EXCEPTION 'Datos incompletos';
  END IF;

  IF NOT p_activo THEN
    DELETE FROM crm_usuario_centros
    WHERE user_id = p_user_id AND centro_id = p_centro_id;
  ELSE
    INSERT INTO crm_usuario_centros (user_id, centro_id)
    VALUES (p_user_id, p_centro_id)
    ON CONFLICT DO NOTHING;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_admin_set_centro_usuario(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_admin_set_centro_usuario(uuid, uuid, boolean) TO authenticated;
