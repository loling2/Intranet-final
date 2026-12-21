/*
# Buscar certificado por codigo CSV

1. Propósito
- Permitir verificar un certificado introduciendo su codigo CSV (formato CSV-XXXXXXXXXXXXXXXXXXXXXXXXXX, 26 caracteres).
- Devuelve solo datos públicos del certificado: nombre del empleado, curso y fecha de emision.
- Si el codigo no existe devuelve NULL (la interfaz mostrara "El certificado no existe").

2. Función nueva
- `public.buscar_certificado_por_csv(p_codigo text)` RETURNS TABLE (nombre_empleado text, nombre_curso text, fecha_emision timestamptz, codigo text)
- SECURITY DEFINER con `SET search_path TO 'public'` para evitar ataques por search_path.
- Normaliza el codigo: quita espacios, pasa a mayusculas, admite introducirlo con o sin el prefijo "CSV-".
- Rechaza codigos con formato invalido devolviendo NULL.
- Solo devuelve filas reales; no inserta ni modifica nada.

3. Seguridad
- RLS se omite deliberadamente dentro de la funcion (SECURITY DEFINER) pero la funcion solo lee
  4 campos publicos del certificado; no expone DNI, puntuacion ni datos sensibles.
- `REVOKE EXECUTE ... FROM PUBLIC, anon` y `GRANT EXECUTE ... TO authenticated`:
  solo usuarios con sesion iniciada pueden verificar certificados.
*/

CREATE OR REPLACE FUNCTION public.buscar_certificado_por_csv(p_codigo text)
RETURNS TABLE (nombre_empleado text, nombre_curso text, fecha_emision timestamptz, codigo text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_codigo_normalizado text;
  v_empleado_id uuid;
BEGIN
  v_codigo_normalizado := upper(regexp_replace(trim(coalesce(p_codigo, '')), '\s', '', 'g'));
  v_codigo_normalizado := regexp_replace(v_codigo_normalizado, '^CSV-', '');

  IF v_codigo_normalizado IS NULL OR v_codigo_normalizado = '' OR length(v_codigo_normalizado) <> 26 OR v_codigo_normalizado !~ '^[A-Z0-9]+$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    e.nombre,
    mc.nombre,
    ce.fecha_emision,
    ce.codigo_verificacion
  FROM certificados_examenes ce
  JOIN empleados e ON e.user_id = ce.usuario_id
  LEFT JOIN moodle_cursos mc ON mc.examen_id = ce.examen_id
  WHERE ce.codigo_verificacion = 'CSV-' || v_codigo_normalizado
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.buscar_certificado_por_csv(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_certificado_por_csv(text) TO authenticated;