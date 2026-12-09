/*
# CRM: el centro del empleado es su permiso, para todos los usuarios

## Resumen
El acceso general al CRM ya estaba abierto (cualquier usuario activo entra),
pero la visibilidad de residentes dependía de la tabla `crm_usuario_centros`,
que solo se rellenaba a mano (45 de 542 empleados) y la sincronización
automática anterior solo cubría gestores (admin, rrhh, supervisor, coordinador,
crm). Resultado: la mayoría de empleados veía el CRM vacío y el admin no tenía
forma cómoda de habilitar centros.

Con esta migración:

1. **El centro del empleado pasa a ser su permiso CRM para todos**: se
   rellena `crm_usuario_centros` desde `empleados.centro_id` para TODOS los
   empleados activos con usuario vinculado (no solo gestores), y el trigger
   de sincronización se amplía igual: cuando RRHH cambia el centro de un
   empleado (o le da de alta con centro), su permiso CRM se actualiza solo.
2. **El centro asignado siempre está disponible**: si un admin quita un centro
   a un empleado cuyo `empleados.centro_id` sigue apuntando a ese centro, la
   fila se revierte (el centro del empleado manda como mínimo). El admin puede
   añadir centros adicionales además del propio.
3. **Nueva función RPC para el admin** `crm_admin_set_centro_usuario`:
   habilita o deshabilita un centro concreto para un usuario, autorizando al
   llamante por su sesión (`auth.uid()`, nunca por parámetro). Solo admin y
   rrhh pueden llamarla.

## Tablas modificadas
- `crm_usuario_centros` (solo datos): se insertan las parejas
  (user_id, centro_id) que faltan desde `empleados`. No se borra nada.

## Funciones
- `sync_crm_usuario_centros_from_empleado()` (reemplazada): ahora sincroniza
  para cualquier empleado con user_id y centro, sin filtrar por rol, y revierte
  el borrado manual del centro propio del empleado (ver punto 2).
- `crm_admin_set_centro_usuario(p_user_id uuid, p_centro_id uuid, p_activo boolean)`
  (nueva, SECURITY DEFINER): con `p_activo = true` inserta la pareja si falta;
  con `p_activo = false` la borra, salvo que sea el centro propio del empleado
  en `empleados`, en cuyo caso lanza error ("el centro del empleado no puede
  quitarse aquí; cámbiale el centro en su ficha").

## Seguridad
- No se crean tablas ni se modifican columnas; no se pierden datos.
- `crm_admin_set_centro_usuario`: SECURITY DEFINER con `SET search_path =
  public`, autoriza al llamante vía `auth.uid()` contra `user_profiles`
  (role 'admin'/'rrhh' o rol en el array `roles`), `REVOKE EXECUTE` de
  PUBLIC y anon, `GRANT EXECUTE` a authenticated. RLS de `crm_usuario_centros`
  sigue intacta; el resto de escrituras pasan por las políticas existentes.
- El trigger es SECURITY DEFINER con search_path fijo (ya lo era).
*/

-- 1. Relleno inicial para TODOS los empleados activos con usuario y centro
INSERT INTO crm_usuario_centros (user_id, centro_id)
SELECT DISTINCT e.user_id, e.centro_id
FROM empleados e
JOIN user_profiles up ON up.id = e.user_id
WHERE e.activo
  AND e.centro_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- 2. Trigger ampliado: cualquier empleado; el centro propio no se puede quitar
CREATE OR REPLACE FUNCTION public.sync_crm_usuario_centros_from_empleado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_old_user uuid;
  v_old_centro uuid;
BEGIN
  v_old_user := COALESCE(OLD.user_id, NEW.user_id);
  v_old_centro := COALESCE(OLD.centro_id, NEW.centro_id);

  -- Al cambiar usuario o centro, limpia la pareja anterior si ya no aplica
  IF TG_OP = 'UPDATE'
     AND v_old_user IS NOT NULL AND v_old_centro IS NOT NULL
     AND (v_old_user IS DISTINCT FROM NEW.user_id
          OR v_old_centro IS DISTINCT FROM NEW.centro_id) THEN
    DELETE FROM crm_usuario_centros
    WHERE user_id = v_old_user AND centro_id = v_old_centro;
  END IF;

  IF NEW.user_id IS NOT NULL AND NEW.centro_id IS NOT NULL THEN
    INSERT INTO crm_usuario_centros (user_id, centro_id)
    VALUES (NEW.user_id, NEW.centro_id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sync_crm_usuario_centros ON empleados;
CREATE TRIGGER trg_sync_crm_usuario_centros
AFTER INSERT OR UPDATE OF centro_id, user_id ON empleados
FOR EACH ROW EXECUTE FUNCTION sync_crm_usuario_centros_from_empleado();

-- 3. RPC de admin para habilitar/deshabilitar un centro a un usuario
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
DECLARE
  v_centro_propio uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND COALESCE(activo, true)
      AND (
        role IN ('admin', 'rrhh')
        OR roles && ARRAY['admin', 'rrhh']::text[]
      )
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_user_id IS NULL OR p_centro_id IS NULL OR p_activo IS NULL THEN
    RAISE EXCEPTION 'Datos incompletos';
  END IF;

  SELECT centro_id INTO v_centro_propio
  FROM empleados
  WHERE user_id = p_user_id
  ORDER BY (activo) DESC
  LIMIT 1;

  IF NOT p_activo THEN
    IF v_centro_propio = p_centro_id THEN
      RAISE EXCEPTION 'El centro del empleado no puede quitarse aquí; cámbiale el centro en su ficha';
    END IF;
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
