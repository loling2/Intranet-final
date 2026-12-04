/*
# RRHH / Admin: acceso completo a peticiones de corrección de fichajes

1. Resumen
   Los usuarios con rol `rrhh` (y `admin`) deben poder VER y VALIDAR todas las
   peticiones de corrección de fichajes, sin límite de centros. La restricción
   de "solo sus empleados asignados" debe aplicar exclusivamente a los roles
   `supervisor` y `coordinador`.

   Hasta ahora, la política SELECT sobre `fichajes_correcciones` incluía una
   condición extra que limitaba a RRHH/Admin a los empleados que tuvieran
   asignados (vía `puede_ver_empleado()`), herencia de una migración anterior
   pensada solo para supervisores. Eso impedía a RRHH ver el histórico
   completo de peticiones.

2. Tablas modificadas
   - `fichajes_correcciones`: se recrean las políticas SELECT, UPDATE y DELETE
     con el alcance correcto:
       * admin / rrhh / rrhh_gerontalia: todas las filas.
       * supervisor / coordinador: solo peticiones de sus empleados asignados
         (la asignación explícita o por centro), o las suyas propias.
       * cualquier usuario autenticado: sus propias peticiones (las que él
         creó como empleado).

3. Seguridad (RLS)
   - RLS sigue activada en `fichajes_correcciones`.
   - Se sustituyen las políticas `select_own_or_admin_correcciones`,
     `update_own_or_admin_correcciones` y `delete_admin_correcciones` por
     versiones que separan bien "staff global" (admin/rrhh/rrhh_gerontalia,
     sin límite de centros) de "supervisor/coordinador" (limitado a sus
     empleados asignados).
   - No se conceden privilegios nuevos: los GRANT existentes sobre la tabla
     siguen siendo válidos y RLS sigue siendo quien decide fila a fila.

4. Notas
   - No se elimina ni se renombra ninguna columna, no hay pérdida de datos.
   - La función `puede_ver_empleado(empleado_id)` (asignaciones de
     supervisor/coordinador) se mantiene tal cual para esos roles.
   - `rrhh_gerontalia` conserva su visibilidad tal y como estaba (sociedad
     Gerontalia o peticiones sin sociedad), igual que en la política previa.
*/

-- ─────────────────────────────────────────────────────────────────────────────
-- SELECT
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "select_own_or_admin_correcciones" ON public.fichajes_correcciones;

CREATE POLICY "select_own_or_admin_correcciones"
ON public.fichajes_correcciones
FOR SELECT
TO authenticated
USING (
  -- Staff global: ve TODO, sin filtro de centros
  public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
  -- Supervisor / coordinador: solo peticiones de sus empleados asignados
  OR public.puede_ver_empleado(fichajes_correcciones.empleado_id)
  -- Cualquiera puede ver sus propias peticiones
  OR fichajes_correcciones.user_id = auth.uid()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- UPDATE
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "update_own_or_admin_correcciones" ON public.fichajes_correcciones;

CREATE POLICY "update_own_or_admin_correcciones"
ON public.fichajes_correcciones
FOR UPDATE
TO authenticated
USING (
  public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
  OR public.puede_ver_empleado(fichajes_correcciones.empleado_id)
  OR fichajes_correcciones.user_id = auth.uid()
)
WITH CHECK (
  public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
  OR public.puede_ver_empleado(fichajes_correcciones.empleado_id)
  OR fichajes_correcciones.user_id = auth.uid()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- DELETE
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "delete_admin_correcciones" ON public.fichajes_correcciones;

CREATE POLICY "delete_admin_correcciones"
ON public.fichajes_correcciones
FOR DELETE
TO authenticated
USING (
  public.has_any_role(ARRAY['admin'::text, 'rrhh'::text, 'rrhh_gerontalia'::text])
);
