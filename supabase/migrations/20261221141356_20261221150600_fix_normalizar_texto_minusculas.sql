/*
# Corrige el orden de la normalización de texto

1. Problema
- La limpieza de caracteres se ejecutaba antes de convertir a minúsculas, así que las letras mayúsculas
  se eliminaban ("Terapeuta" -> "erapeutacupacional", "GEROCULTOR/A" -> vacío) y todos los puestos
  acababan mapeados a Auxiliar.

2. Cambio
- Primero se convierte a minúsculas y después se quitan acentos y signos. Se reajustan las asignaciones
  existentes con el puesto real y se completa el llenado para quien falte.
*/

CREATE OR REPLACE FUNCTION public.crm_residencias_normalizar_texto(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(translate(lower(coalesce(p_texto, '')), 'áéíóúüñç', 'aeiouuinc'), '[^a-z0-9]', '', 'g');
$$;

WITH puestos AS (
  SELECT DISTINCT e.user_id, e.puesto_tag_id
  FROM public.empleados e
  WHERE COALESCE(e.activo, true) AND e.user_id IS NOT NULL AND e.puesto_tag_id IS NOT NULL
),
correcciones AS (
  SELECT p.user_id, pf.id AS perfil_id, r.id AS rol_id
  FROM puestos p
  JOIN public.crm_residencias_perfiles pf ON pf.codigo = 'crm-residencias'
  CROSS JOIN LATERAL (SELECT public.crm_residencias_rol_por_puesto(p.puesto_tag_id) AS codigo) m
  JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = pf.id AND r.codigo = m.codigo AND r.activo = true
)
UPDATE public.crm_residencias_usuario_roles ur
SET rol_profesional_id = c.rol_id
FROM correcciones c
WHERE ur.usuario_id = c.user_id
  AND ur.perfil_id = c.perfil_id
  AND ur.rol_profesional_id <> c.rol_id
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_residencias_usuario_roles otros
    WHERE otros.usuario_id = ur.usuario_id AND otros.perfil_id = ur.perfil_id
      AND otros.rol_profesional_id = c.rol_id AND otros.id <> ur.id
  );

INSERT INTO public.crm_residencias_usuario_roles (perfil_id, usuario_id, rol_profesional_id, activo)
SELECT pf.id, e.user_id, r.id, true
FROM public.empleados e
JOIN public.crm_residencias_perfiles pf ON pf.codigo = 'crm-residencias'
CROSS JOIN LATERAL (SELECT public.crm_residencias_rol_por_puesto(e.puesto_tag_id) AS codigo) m
JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = pf.id AND r.codigo = m.codigo AND r.activo = true
WHERE COALESCE(e.activo, true) AND e.user_id IS NOT NULL
ON CONFLICT (perfil_id, usuario_id, rol_profesional_id) DO NOTHING;
