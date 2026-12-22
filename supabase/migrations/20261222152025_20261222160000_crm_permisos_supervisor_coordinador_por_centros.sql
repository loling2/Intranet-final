/*
# Permisos CRM para supervisores y coordinadores con alcance por centro

## 1. Objetivo
- El perfil Supervisor debe ver la pestaña Permisos del CRM.
- Un supervisor debe consultar y modificar asignaciones de empleados únicamente
  en sus centros asignados.
- Un coordinador debe consultar y modificar las asignaciones de los centros de
  los supervisores que tiene vinculados en `coordinador_supervisores`.
- Admin y RRHH mantienen el alcance global.

## 2. Funciones
- `crm_puede_ver_centro(uuid)`: comprueba el alcance de centro del usuario
  autenticado, incluyendo los supervisores vinculados al coordinador.
- `crm_puede_gestionar_centro(uuid)`: limita las altas, bajas y cambios de
  permisos de centro al mismo alcance, manteniendo la validación en servidor.
- `crm_admin_set_centro_usuario` conserva su firma y aplica la nueva validación.

## 3. Seguridad
- Las funciones son SECURITY DEFINER y fijan `search_path` a `public`.
- Las políticas de `crm_usuario_centros` se reemplazan por políticas separadas
  para SELECT, INSERT, UPDATE y DELETE.
- No se crean tablas, no se modifican columnas y no se eliminan registros.
- Admin/RRHH conservan acceso global; supervisores y coordinadores quedan
  limitados por centro en servidor, no solo mediante filtros de interfaz.
*/

CREATE OR REPLACE FUNCTION public.crm_puede_ver_centro(p_centro_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT EXISTS (
  SELECT 1
  FROM public.user_profiles up
  WHERE up.id = auth.uid()
    AND COALESCE(up.activo, true)
    AND (
      up.role IN ('admin', 'rrhh')
      OR up.roles && ARRAY['admin', 'rrhh']::text[]
      OR EXISTS (
        SELECT 1
        FROM public.crm_usuario_centros propio
        WHERE propio.user_id = auth.uid()
          AND propio.centro_id = p_centro_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.coordinador_supervisores cs
        JOIN public.crm_usuario_centros supervisor_centro
          ON supervisor_centro.user_id = cs.supervisor_id
        WHERE cs.coordinador_id = auth.uid()
          AND supervisor_centro.centro_id = p_centro_id
      )
    )
);
$function$;

CREATE OR REPLACE FUNCTION public.crm_puede_gestionar_centro(p_centro_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT public.crm_es_gestor() AND public.crm_puede_ver_centro(p_centro_id);
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_puede_ver_centro(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_puede_ver_centro(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_puede_gestionar_centro(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_puede_gestionar_centro(uuid) TO authenticated;

DROP POLICY IF EXISTS "select_crm_usuario_centros" ON public.crm_usuario_centros;
CREATE POLICY "select_crm_usuario_centros" ON public.crm_usuario_centros FOR SELECT
TO authenticated
USING (public.crm_puede_ver_centro(centro_id));

DROP POLICY IF EXISTS "insert_crm_usuario_centros" ON public.crm_usuario_centros;
CREATE POLICY "insert_crm_usuario_centros" ON public.crm_usuario_centros FOR INSERT
TO authenticated
WITH CHECK (public.crm_puede_gestionar_centro(centro_id));

DROP POLICY IF EXISTS "update_crm_usuario_centros" ON public.crm_usuario_centros;
CREATE POLICY "update_crm_usuario_centros" ON public.crm_usuario_centros FOR UPDATE
TO authenticated
USING (public.crm_puede_gestionar_centro(centro_id))
WITH CHECK (public.crm_puede_gestionar_centro(centro_id));

DROP POLICY IF EXISTS "delete_crm_usuario_centros" ON public.crm_usuario_centros;
CREATE POLICY "delete_crm_usuario_centros" ON public.crm_usuario_centros FOR DELETE
TO authenticated
USING (public.crm_puede_gestionar_centro(centro_id));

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
  IF NOT public.crm_es_gestor() OR NOT public.crm_puede_gestionar_centro(p_centro_id) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  IF p_user_id IS NULL OR p_centro_id IS NULL OR p_activo IS NULL THEN
    RAISE EXCEPTION 'Datos incompletos';
  END IF;

  IF p_activo THEN
    INSERT INTO public.crm_usuario_centros (user_id, centro_id)
    VALUES (p_user_id, p_centro_id)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.crm_usuario_centros
    WHERE user_id = p_user_id AND centro_id = p_centro_id;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_admin_set_centro_usuario(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_admin_set_centro_usuario(uuid, uuid, boolean) TO authenticated;
