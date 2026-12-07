/*
# Corrección del registro automático de logs

## Objetivo
- Mantener el registro de cambios de CRM-Residencias y devolver correctamente la fila
  nueva o antigua desde el trigger para operaciones INSERT, UPDATE y DELETE.
- Mantener la consulta segura de empleados limitada por centro asignado para supervisores
  y coordinadores.
*/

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

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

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