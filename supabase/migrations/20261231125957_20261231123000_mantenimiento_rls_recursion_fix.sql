/*
# Corregir la recursión de las políticas de mantenimiento

1. Objetivo
- Resolver el error `infinite recursion detected in policy for relation mantenimiento_incidencias`.
- Mantener exactamente las mismas reglas de visibilidad para gestores, creadores,
  trabajadores derivados y personal autorizado por centro.

2. Funciones
- `mantenimiento_puede_ver_incidencia(uuid)`: función interna que comprueba si
  la persona autenticada puede consultar una incidencia y sus datos relacionados.
  Se ejecuta con los permisos del sistema para que la consulta de autorización no
  vuelva a evaluar las políticas RLS que está usando.

3. Políticas modificadas
- `mantenimiento_incidencias_select_scope`
- `mantenimiento_incidencia_asignaciones_select_scope`
- `mantenimiento_fotos_select_scope`
- `mantenimiento_notas_select_scope`
- `mantenimiento_historial_select_scope`

Todas delegan ahora en la función común y dejan de consultarse mutuamente.

4. Seguridad
- RLS continúa habilitado.
- No se conceden escrituras directas.
- La función usa `auth.uid()` para identificar al usuario real.
- Se revoca la ejecución a `PUBLIC` y `anon`, y solo se concede a
  `authenticated`, que es el único rol de estas políticas.
- No se eliminan datos ni se modifican columnas.

5. Compatibilidad
- Se conservan las derivaciones antiguas mediante `asignado_a_id`.
- También se conservan las derivaciones múltiples de la tabla de asignaciones.
*/

CREATE OR REPLACE FUNCTION public.mantenimiento_puede_ver_incidencia(p_incidencia_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.mantenimiento_incidencias mi
    WHERE mi.id = p_incidencia_id
      AND (
        mi.creado_por_id = auth.uid()
        OR public.crm_es_gestor()
        OR mi.asignado_a_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.mantenimiento_incidencia_asignaciones mia
          WHERE mia.incidencia_id = mi.id
            AND mia.asignado_a_id = auth.uid()
        )
        OR (
          NOT public.mantenimiento_es_tecnico()
          AND EXISTS (
            SELECT 1
            FROM public.crm_usuario_centros ucc
            WHERE ucc.user_id = auth.uid()
              AND ucc.centro_id = mi.centro_id
          )
        )
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.mantenimiento_puede_ver_incidencia(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mantenimiento_puede_ver_incidencia(uuid) TO authenticated;

DROP POLICY IF EXISTS "mantenimiento_incidencias_select_scope" ON public.mantenimiento_incidencias;
CREATE POLICY "mantenimiento_incidencias_select_scope"
ON public.mantenimiento_incidencias FOR SELECT TO authenticated
USING (public.mantenimiento_puede_ver_incidencia(id));

DROP POLICY IF EXISTS "mantenimiento_asignaciones_select_scope" ON public.mantenimiento_incidencia_asignaciones;
CREATE POLICY "mantenimiento_asignaciones_select_scope"
ON public.mantenimiento_incidencia_asignaciones FOR SELECT TO authenticated
USING (public.mantenimiento_puede_ver_incidencia(incidencia_id));

DROP POLICY IF EXISTS "mantenimiento_fotos_select_scope" ON public.mantenimiento_incidencia_fotos;
CREATE POLICY "mantenimiento_fotos_select_scope"
ON public.mantenimiento_incidencia_fotos FOR SELECT TO authenticated
USING (public.mantenimiento_puede_ver_incidencia(incidencia_id));

DROP POLICY IF EXISTS "mantenimiento_notas_select_scope" ON public.mantenimiento_incidencia_notas;
CREATE POLICY "mantenimiento_notas_select_scope"
ON public.mantenimiento_incidencia_notas FOR SELECT TO authenticated
USING (public.mantenimiento_puede_ver_incidencia(incidencia_id));

DROP POLICY IF EXISTS "mantenimiento_historial_select_scope" ON public.mantenimiento_incidencia_historial;
CREATE POLICY "mantenimiento_historial_select_scope"
ON public.mantenimiento_incidencia_historial FOR SELECT TO authenticated
USING (public.mantenimiento_puede_ver_incidencia(incidencia_id));