/*
# Asignación automática del rol profesional de CRM-Residencias según el puesto de trabajo

1. Comportamiento
- Cada empleado activo recibe automáticamente en CRM-Residencias el perfil profesional equivalente a su puesto:
  gerocultor/cuidador -> Gerocultor, enfermero/a -> Enfermería, médico/a -> Médico, psicólogo/a -> Psicólogo,
  fisioterapeuta -> Fisioterapeuta, logopeda -> Logopeda, terapeuta ocupacional -> Terapeuta ocupacional,
  trabajador social -> Trabajador social, TASOC/integrador social/monitor deportivo -> Animador sociocultural,
  educador/a social -> Educador, director/gerente -> Director, administración -> Administración,
  recepción -> Recepción, y cualquier otro puesto (cocina, limpieza, mantenimiento, conductor, etc.) -> Auxiliar.
- La comparación ignora mayúsculas, acentos y signos (GEROCULTOR/A y Gerocultor coinciden).
- Se rellenan los roles que falten para todos los empleados activos actuales (con cuenta de usuario).
- Un disparador en la tabla de empleados mantiene la regla: al dar de alta un empleado o cambiarle el puesto,
  se le asigna el rol equivalente. Nunca borra ni desactiva roles asignados a mano.

2. Seguridad
- Las funciones son SECURITY DEFINER con search_path fijo; solo las usa el sistema vía disparador.
- Se revoca EXECUTE a PUBLIC y anon, y no se concede a usuarios.
- La tabla de asignaciones conserva sus políticas: escribir sigue reservado a administración/RRHH.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_normalizar_texto(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(regexp_replace(translate(coalesce(p_texto, ''), 'ÁÉÍÓÚÜÑÇáéíóúüñç', 'AEIOUUNcaeoiouinc'), '[^a-z0-9]', '', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.crm_residencias_rol_por_puesto(p_puesto_tag_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
BEGIN
  IF p_puesto_tag_id IS NULL THEN
    RETURN 'auxiliar';
  END IF;
  SELECT public.crm_residencias_normalizar_texto(nombre) INTO v_norm FROM public.puesto_tags WHERE id = p_puesto_tag_id;
  IF strpos(v_norm, 'psicolog') > 0 THEN RETURN 'psicologo'; END IF;
  IF strpos(v_norm, 'psiqui') > 0 THEN RETURN 'psiquiatra'; END IF;
  IF strpos(v_norm, 'enfermer') > 0 THEN RETURN 'enfermeria'; END IF;
  IF strpos(v_norm, 'fisioterap') > 0 THEN RETURN 'fisioterapeuta'; END IF;
  IF strpos(v_norm, 'logoped') > 0 THEN RETURN 'logopeda'; END IF;
  IF strpos(v_norm, 'terapeutaocupacional') > 0 OR strpos(v_norm, 'terapiaocupacional') > 0 THEN RETURN 'terapeuta_ocupacional'; END IF;
  IF strpos(v_norm, 'gerocultor') > 0 OR strpos(v_norm, 'cuidador') > 0 THEN RETURN 'gerocultor'; END IF;
  IF strpos(v_norm, 'trabajadorsocial') > 0 THEN RETURN 'trabajador_social'; END IF;
  IF strpos(v_norm, 'tasoc') > 0 OR strpos(v_norm, 'integradorsocial') > 0 OR strpos(v_norm, 'monitordeportivo') > 0 OR strpos(v_norm, 'animacionsociocultural') > 0 THEN RETURN 'animador_sociocultural'; END IF;
  IF strpos(v_norm, 'educador') > 0 OR strpos(v_norm, 'pedagog') > 0 THEN RETURN 'educador'; END IF;
  IF strpos(v_norm, 'podolog') > 0 THEN RETURN 'podologo'; END IF;
  IF strpos(v_norm, 'dietist') > 0 OR strpos(v_norm, 'dieteta') > 0 THEN RETURN 'dietista'; END IF;
  IF strpos(v_norm, 'director') > 0 OR strpos(v_norm, 'gerente') > 0 THEN RETURN 'director'; END IF;
  IF strpos(v_norm, 'administrativ') > 0 OR strpos(v_norm, 'administracion') > 0 OR strpos(v_norm, 'contable') > 0 THEN RETURN 'administracion'; END IF;
  IF strpos(v_norm, 'recepcion') > 0 THEN RETURN 'recepcion'; END IF;
  RETURN 'auxiliar';
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_residencias_asignar_rol_por_puesto(p_usuario_id uuid, p_puesto_tag_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_perfil uuid;
  v_rol uuid;
BEGIN
  IF p_usuario_id IS NULL THEN RETURN; END IF;
  SELECT id INTO v_perfil FROM public.crm_residencias_perfiles WHERE codigo = 'crm-residencias';
  IF v_perfil IS NULL THEN RETURN; END IF;
  SELECT id INTO v_rol
  FROM public.crm_residencias_roles_profesionales
  WHERE perfil_id = v_perfil
    AND codigo = public.crm_residencias_rol_por_puesto(p_puesto_tag_id)
    AND activo = true;
  IF v_rol IS NULL THEN RETURN; END IF;
  INSERT INTO public.crm_residencias_usuario_roles (perfil_id, usuario_id, rol_profesional_id, activo)
  VALUES (v_perfil, p_usuario_id, v_rol, true)
  ON CONFLICT (perfil_id, usuario_id, rol_profesional_id) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_normalizar_texto(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.crm_residencias_rol_por_puesto(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.crm_residencias_asignar_rol_por_puesto(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_normalizar_texto(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.crm_residencias_rol_por_puesto(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_residencias_sync_rol_empleado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND COALESCE(NEW.activo, true) THEN
    PERFORM public.crm_residencias_asignar_rol_por_puesto(NEW.user_id, NEW.puesto_tag_id);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_residencias_sync_rol_empleado() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_crm_residencias_sync_rol_empleado ON public.empleados;
CREATE TRIGGER trg_crm_residencias_sync_rol_empleado
  AFTER INSERT OR UPDATE OF user_id, puesto_tag_id, activo
  ON public.empleados
  FOR EACH ROW EXECUTE FUNCTION public.crm_residencias_sync_rol_empleado();

INSERT INTO public.crm_residencias_usuario_roles (perfil_id, usuario_id, rol_profesional_id, activo)
SELECT pf.id, e.user_id, r.id, true
FROM public.empleados e
JOIN public.crm_residencias_perfiles pf ON pf.codigo = 'crm-residencias'
CROSS JOIN LATERAL (SELECT public.crm_residencias_rol_por_puesto(e.puesto_tag_id) AS codigo) m
JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = pf.id AND r.codigo = m.codigo AND r.activo = true
WHERE COALESCE(e.activo, true) AND e.user_id IS NOT NULL
ON CONFLICT (perfil_id, usuario_id, rol_profesional_id) DO NOTHING;
