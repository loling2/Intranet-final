/*
# Tabla de actas para el panel de CRM-Residencias

1. Objetivo
- El panel de CRM-Residencias gana la pestaña «Actas», equivalente a la del CRM existente, para registrar reuniones y sus acuerdos a nivel de panel (no ligadas a un residente concreto).

2. Nueva tabla
- `crm_residencias_actas`: actas de reuniones del panel.
- `id` (uuid, clave primaria), `titulo` (obligatorio), `fecha` (fecha obligatoria), `tipo` (tipo de reunión), `contenido` (desarrollo), `acuerdos` (acuerdos adoptados), `participantes` (asistentes), `autor` (quien la redacta), `created_at`.

3. Seguridad
- RLS activada con cuatro políticas separadas (ver, crear, editar, borrar).
- Administración y RRHH tienen acceso completo; el resto de profesionales depende de los permisos por rol de la pestaña «actas» (misma tabla de permisos que el resto del módulo).
- Acceso restringido a usuarios autenticados.

4. Permisos iniciales
- Se da de alta la pestaña «actas» en el catálogo de pestañas para que aparezca en el gestor de permisos, con ver/crear/editar permitidos y borrar denegado por defecto para cada rol profesional activo.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_actas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL,
  fecha date NOT NULL,
  tipo text,
  contenido text,
  acuerdos text,
  participantes text,
  autor text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.crm_residencias_actas ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_residencias_actas TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_actas_select" ON public.crm_residencias_actas;
CREATE POLICY "crm_residencias_actas_select"
ON public.crm_residencias_actas FOR SELECT
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh() OR public.crm_residencias_tiene_permiso('actas', 'ver'));

DROP POLICY IF EXISTS "crm_residencias_actas_insert" ON public.crm_residencias_actas;
CREATE POLICY "crm_residencias_actas_insert"
ON public.crm_residencias_actas FOR INSERT
TO authenticated
WITH CHECK (public.crm_residencias_es_admin_o_rrhh() OR public.crm_residencias_tiene_permiso('actas', 'crear'));

DROP POLICY IF EXISTS "crm_residencias_actas_update" ON public.crm_residencias_actas;
CREATE POLICY "crm_residencias_actas_update"
ON public.crm_residencias_actas FOR UPDATE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh() OR public.crm_residencias_tiene_permiso('actas', 'editar'))
WITH CHECK (public.crm_residencias_es_admin_o_rrhh() OR public.crm_residencias_tiene_permiso('actas', 'editar'));

DROP POLICY IF EXISTS "crm_residencias_actas_delete" ON public.crm_residencias_actas;
CREATE POLICY "crm_residencias_actas_delete"
ON public.crm_residencias_actas FOR DELETE
TO authenticated
USING (public.crm_residencias_es_admin_o_rrhh() OR public.crm_residencias_tiene_permiso('actas', 'borrar'));

INSERT INTO public.crm_residencias_pestanas (perfil_id, clave, nombre, seccion, orden, activo)
SELECT id, 'actas', 'Actas', 'general', 17, true
FROM public.crm_residencias_perfiles
WHERE codigo = 'crm-residencias'
ON CONFLICT (perfil_id, clave) DO UPDATE SET nombre = EXCLUDED.nombre, seccion = EXCLUDED.seccion, orden = EXCLUDED.orden, activo = true;

INSERT INTO public.crm_residencias_permisos (perfil_id, rol_profesional_id, pestana_id, puede_ver, puede_crear, puede_editar, puede_borrar)
SELECT p.id, r.id, t.id, true, true, true, false
FROM public.crm_residencias_perfiles p
JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id = p.id AND r.activo = true
JOIN public.crm_residencias_pestanas t ON t.perfil_id = p.id AND t.clave = 'actas'
ON CONFLICT (rol_profesional_id, pestana_id) DO NOTHING;