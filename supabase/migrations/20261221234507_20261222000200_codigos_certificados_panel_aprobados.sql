/*
# Códigos CSV para el panel de aprobados

1. Propósito
- Permitir que el panel de Formación → Aprobados muestre el código CSV de cada certificado.
- Devolver únicamente los códigos asociados al curso seleccionado y a empleados que lo han superado.

2. Función nueva
- `public.obtener_codigos_certificados_curso(p_curso_id uuid)`.
- Devuelve `empleado_id` y `codigo_verificacion` para el curso indicado.
- Une cursos, certificados y empleados en el servidor para evitar consultas directas que expongan certificados de otros usuarios.

3. Seguridad
- Solo pueden usarla administradores, RRHH o el perfil Formación.
- Se revoca el acceso público y anónimo; se concede únicamente a usuarios autenticados.
- SECURITY DEFINER con search_path fijo.
*/

CREATE OR REPLACE FUNCTION public.obtener_codigos_certificados_curso(p_curso_id uuid)
RETURNS TABLE (empleado_id uuid, codigo_verificacion text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (is_admin() OR get_my_role() = 'formacion' OR is_admin_or_rrhh()) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    ce.codigo_verificacion
  FROM moodle_cursos mc
  JOIN certificados_examenes ce ON ce.examen_id = mc.examen_id
  JOIN empleados e ON e.user_id = ce.usuario_id
  JOIN moodle_asignaciones ma ON ma.curso_id = mc.id AND ma.empleado_id = e.id
  WHERE mc.id = p_curso_id
    AND ma.estado = 'completado'
    AND ce.codigo_verificacion IS NOT NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.obtener_codigos_certificados_curso(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_codigos_certificados_curso(uuid) TO authenticated;