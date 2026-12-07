/*
# Logs de CRM-Residencias y alcance de empleados por centro

## 1. Objetivo
- Añadir una pestaña de Logs independiente para CRM-Residencias.
- Registrar en servidor las altas, modificaciones, cambios de estado y borrados físicos de residentes.
- Limitar la lista de empleados que puede consultar un supervisor o coordinador a los empleados de sus centros asignados.

## 2. Nueva tabla
- `crm_residencias_logs`
  - `id`: identificador del registro.
  - `residente_id`: residente relacionado; queda a NULL si el expediente se borra físicamente.
  - `evento`: tipo de acción registrada.
  - `descripcion`: descripción legible de la acción.
  - `autor_id`, `autor_nombre`, `autor_email`: usuario que realizó la operación.
  - `metadata`: datos auxiliares no sensibles para mostrar el contexto del evento.
  - `created_at`: fecha y hora del registro.

## 3. Seguridad de logs
- RLS activado con cuatro políticas separadas.
- Solo administración y RRHH pueden consultar los logs.
- Los registros no se pueden crear, editar ni borrar desde el navegador.
- El trigger usa una función SECURITY DEFINER con `search_path` fijo y ejecución remota revocada.

## 4. Alcance por centro
- Se crea `get_crm_empleados_asignables()`, que devuelve todos los empleados para admin/RRHH y solo los empleados cuyo `centro_id` está asignado al supervisor o coordinador autenticado.
- La función no acepta el usuario solicitante como parámetro: siempre usa `auth.uid()`.
- Se mantienen las asignaciones y los datos existentes.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  residente_id uuid REFERENCES public.crm_residencias_residentes(id) ON DELETE SET NULL,
  evento text NOT NULL,
  descripcion text NOT NULL,
  autor_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  autor_nombre text NOT NULL DEFAULT '',
  autor_email text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_residencias_logs_fecha_idx
  ON public.crm_residencias_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS crm_residencias_logs_residente_idx
  ON public.crm_residencias_logs (residente_id, created_at DESC);

ALTER TABLE public.crm_residencias_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.crm_residencias_logs TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_logs_select" ON public.crm_residencias_logs;
CREATE POLICY "crm_residencias_logs_select"
ON public.crm_residencias_logs FOR SELECT TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh());

DROP POLICY IF EXISTS "crm_residencias_logs_insert" ON public.crm_residencias_logs;
CREATE POLICY "crm_residencias_logs_insert"
ON public.crm_residencias_logs FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS "crm_residencias_logs_update" ON public.crm_residencias_logs;
CREATE POLICY "crm_residencias_logs_update"
ON public.crm_residencias_logs FOR UPDATE TO authenticated
USING (false)
WITH CHECK (false);

DROP POLICY IF EXISTS "crm_residencias_logs_delete" ON public.crm_residencias_logs;
CREATE POLICY "crm_residencias_logs_delete"
ON public.crm_residencias_logs FOR DELETE TO authenticated
USING (false);

CREATE OR REPLACE FUNCTION public.crm_residencias_registrar_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_residente record;
  v_actor record;
  v_evento text;
  v_descripcion text;
  v_residente_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_residente := OLD;
    v_residente_id := OLD.id;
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
      'residente_nombre', concat_ws(' ', v_residente.nombre, v_residente.apellidos),
      'centro_id', v_residente.centro_id,
      'activo', v_residente.activo
    )
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS crm_residencias_residentes_logs_trigger ON public.crm_residencias_residentes;
CREATE TRIGGER crm_residencias_residentes_logs_trigger
AFTER INSERT OR UPDATE OR DELETE ON public.crm_residencias_residentes
FOR EACH ROW EXECUTE FUNCTION public.crm_residencias_registrar_log();

REVOKE EXECUTE ON FUNCTION public.crm_residencias_registrar_log() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_crm_empleados_asignables()
RETURNS TABLE (
  user_id uuid,
  nombre text,
  apellidos text,
  puesto_tag_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
  SELECT DISTINCT ON (e.user_id)
    e.user_id,
    e.nombre,
    e.apellidos,
    e.puesto_tag_id
  FROM public.empleados e
  JOIN public.user_profiles up ON up.id = e.user_id
  WHERE e.activo = true
    AND e.user_id IS NOT NULL
    AND (
      up.role IN ('admin', 'rrhh')
      OR COALESCE(up.roles, ARRAY[]::text[]) && ARRAY['admin', 'rrhh']::text[]
      OR (
        EXISTS (
          SELECT 1
          FROM public.user_profiles actor
          WHERE actor.id = auth.uid()
            AND actor.activo = true
            AND (
              actor.role IN ('supervisor', 'coordinador')
              OR COALESCE(actor.roles, ARRAY[]::text[]) && ARRAY['supervisor', 'coordinador']::text[]
            )
        )
        AND EXISTS (
          SELECT 1
          FROM public.crm_usuario_centros scope
          WHERE scope.user_id = auth.uid()
            AND scope.centro_id = e.centro_id
        )
      )
    )
  ORDER BY e.user_id, e.nombre, e.apellidos;
$$;

REVOKE EXECUTE ON FUNCTION public.get_crm_empleados_asignables() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_crm_empleados_asignables() TO authenticated;