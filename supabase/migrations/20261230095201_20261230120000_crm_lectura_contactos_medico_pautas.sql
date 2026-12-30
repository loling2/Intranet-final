/*
# Permitir lectura general de contactos, información médica y pautas

1. Objetivo
- Los usuarios autenticados que pueden consultar un residente por su centro o asignación deben poder leer sus contactos, información médica y pautas profesionales.
- La visibilidad se amplía para lectura, pero no se convierte en acceso global a residentes de otros centros.

2. Tablas modificadas
- `crm_residente_contactos`: lectura mediante `crm_puede_ver_residente(usuario_servicio_id)`.
- `crm_residente_medico`: lectura mediante `crm_puede_ver_residente(usuario_servicio_id)`.
- `crm_pautas`: lectura mediante `crm_puede_ver_residente(usuario_servicio_id)`.

3. Seguridad
- Se mantienen las políticas de escritura de contactos e información médica para gestores con acceso al residente.
- Las inserciones y actualizaciones de pautas quedan limitadas a gestores con acceso al residente.
- Se mantienen las políticas de borrado existentes.
- No se concede acceso a usuarios anónimos ni a residentes fuera del alcance permitido por `crm_puede_ver_residente`.

4. Notas
- La migración es idempotente: reemplaza únicamente las políticas nombradas y no elimina datos.
- La regla de centros y asignaciones existente sigue siendo la autoridad para determinar qué residentes puede consultar cada usuario.
*/

DROP POLICY IF EXISTS "crm_contactos_select" ON public.crm_residente_contactos;
CREATE POLICY "crm_contactos_select"
ON public.crm_residente_contactos
FOR SELECT
TO authenticated
USING (crm_puede_ver_residente(usuario_servicio_id));

DROP POLICY IF EXISTS "crm_medico_select" ON public.crm_residente_medico;
CREATE POLICY "crm_medico_select"
ON public.crm_residente_medico
FOR SELECT
TO authenticated
USING (crm_puede_ver_residente(usuario_servicio_id));

DROP POLICY IF EXISTS "crm_pautas_select" ON public.crm_pautas;
CREATE POLICY "crm_pautas_select"
ON public.crm_pautas
FOR SELECT
TO authenticated
USING (crm_puede_ver_residente(usuario_servicio_id));

DROP POLICY IF EXISTS "crm_pautas_insert" ON public.crm_pautas;
CREATE POLICY "crm_pautas_insert"
ON public.crm_pautas
FOR INSERT
TO authenticated
WITH CHECK (crm_es_gestor() AND crm_puede_ver_residente(usuario_servicio_id));

DROP POLICY IF EXISTS "crm_pautas_update" ON public.crm_pautas;
CREATE POLICY "crm_pautas_update"
ON public.crm_pautas
FOR UPDATE
TO authenticated
USING (crm_es_gestor() AND crm_puede_ver_residente(usuario_servicio_id))
WITH CHECK (crm_es_gestor() AND crm_puede_ver_residente(usuario_servicio_id));