/*
# Ampliar busqueda de certificado por CSV con datos del diploma

1. Propósito
- La funcion `buscar_certificado_por_csv` pasa a devolver todos los datos necesarios para
  volver a generar el diploma en PDF: DNI, duracion del curso, nota, empresa, contenidos y curso_id.
- Sigue devolviendo una sola fila o ninguna (codigo no encontrado => cero filas).

2. Función reemplazada
- DROP + CREATE de `public.buscar_certificado_por_csv(p_codigo text)` con columnas:
  nombre_empleado, dni, nombre_curso, duracion_curso, fecha_emision, codigo, puntuacion,
  sociedad_nombre, id_sociedad, curso_id, contenidos.
- No toca datos: solo la definicion de la funcion.

3. Seguridad
- `REVOKE EXECUTE ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated`:
  solo usuarios con sesion iniciada pueden verificar certificados.
- SECURITY DEFINER + search_path fijo; solo lectura.
*/

DROP FUNCTION IF EXISTS public.buscar_certificado_por_csv(text);

CREATE FUNCTION public.buscar_certificado_por_csv(p_codigo text)
RETURNS TABLE (
  nombre_empleado text,
  dni text,
  nombre_curso text,
  duracion_curso text,
  fecha_emision timestamptz,
  codigo text,
  puntuacion integer,
  sociedad_nombre text,
  id_sociedad uuid,
  curso_id uuid,
  contenidos text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_codigo_normalizado text;
BEGIN
  v_codigo_normalizado := upper(regexp_replace(trim(coalesce(p_codigo, '')), '\s', '', 'g'));
  v_codigo_normalizado := regexp_replace(v_codigo_normalizado, '^CSV-', '');

  IF v_codigo_normalizado IS NULL OR v_codigo_normalizado = '' OR length(v_codigo_normalizado) <> 26 OR v_codigo_normalizado !~ '^[A-Z0-9]+$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    e.nombre,
    e.dni,
    mc.nombre,
    mc.duracion_estimada,
    ce.fecha_emision,
    ce.codigo_verificacion,
    ea.puntuacion,
    s.nombre,
    e.id_sociedad,
    mc.id,
    mc.certificado_contenidos
  FROM certificados_examenes ce
  JOIN empleados e ON e.user_id = ce.usuario_id
  LEFT JOIN moodle_cursos mc ON mc.examen_id = ce.examen_id
  LEFT JOIN sociedades s ON s.id = e.id_sociedad
  LEFT JOIN examen_asignaciones ea ON ea.examen_id = ce.examen_id AND ea.empleado_id = e.id
  WHERE ce.codigo_verificacion = 'CSV-' || v_codigo_normalizado
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.buscar_certificado_por_csv(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_certificado_por_csv(text) TO authenticated;