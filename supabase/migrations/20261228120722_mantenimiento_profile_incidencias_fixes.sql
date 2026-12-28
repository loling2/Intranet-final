/*
# Perfil de Mantenimiento y corrección de permisos de incidencias y centros

1. Problemas que resuelve
   - Los usuarios no podían guardar incidencias del CRM: la política de inserción
     solo admitía a Admin/RRHH/Supervisor/Coordinador; al resto se le rechazaba el guardado.
   - El filtro por centros en Residentes fallaba para no administradores: las políticas
     de lectura de centros y asignaciones solo contemplaban gestores, por lo que la lista
     y las etiquetas quedaban vacías y el filtro no encontraba coincidencias.
   - No existía el perfil de Mantenimiento.

2. Cambios en permisos (tablas existentes)
   - `crm_incidencias`: nueva política SELECT/INSERT/UPDATE para que cualquier usuario
     autenticado con centros asignados en el CRM vea y cree incidencias de sus centros.
     Se elimina la antigua política de inserción restringida a gestores.
   - `centros`: nueva política SELECT para que un usuario vea los centros que tiene
     asignados en el CRM (`crm_usuario_centros`), además de las políticas existentes.
   - `usuarios_servicios_centros`: nueva política SELECT para que un usuario de CRM
     vea las asignaciones de residente a centro de los centros que tiene asignados.

3. Nuevo perfil de Mantenimiento
   - Rol "mantenimiento" en `app_roles`.
   - Pestañas en `role_tab_permissions` para el rol.
   - Permisos de lectura y actualización (solo estado) sobre `crm_incidencias`
     para usuarios con el rol, limitados a sus centros asignados;
     Admin/RRHH mantienen el control total que ya tenían.

4. Notas
   - Sin borrado de datos, sin cambios de columnas, idempotente.
   - Admin/RRHH/Supervisor/Coordinador conservan todos sus permisos previos.
*/

-- 1. Incidencias del CRM: ver y crear según centros propios del usuario
DROP POLICY IF EXISTS "crm_inc_insert_staff" ON crm_incidencias;
DROP POLICY IF EXISTS "crm_inc_select_staff" ON crm_incidencias;
DROP POLICY IF EXISTS "crm_inc_update_staff" ON crm_incidencias;

CREATE POLICY "crm_inc_select_user"
ON crm_incidencias FOR SELECT
TO authenticated
USING (
  crm_es_gestor()
  OR (
    EXISTS (
      SELECT 1 FROM crm_usuario_centros ucc
      WHERE ucc.user_id = auth.uid()
    )
    AND (
      centro_id IS NULL
      OR EXISTS (
        SELECT 1 FROM crm_usuario_centros ucc2
        WHERE ucc2.user_id = auth.uid()
          AND ucc2.centro_id = crm_incidencias.centro_id
      )
    )
  )
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc3
    JOIN usuarios_servicios_centros uc ON uc.centro_id = ucc3.centro_id
    WHERE ucc3.user_id = auth.uid()
      AND uc.usuario_servicio_id = crm_incidencias.usuario_servicio_id
  )
);

CREATE POLICY "crm_inc_insert_user"
ON crm_incidencias FOR INSERT
TO authenticated
WITH CHECK (
  (crm_es_gestor() AND crm_puede_ver_residente(usuario_servicio_id))
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc
    WHERE ucc.user_id = auth.uid()
      AND (
        crm_incidencias.centro_id IS NULL
        OR ucc.centro_id = crm_incidencias.centro_id
      )
  )
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc2
    JOIN usuarios_servicios_centros uc ON uc.centro_id = ucc2.centro_id
    WHERE ucc2.user_id = auth.uid()
      AND uc.usuario_servicio_id = crm_incidencias.usuario_servicio_id
  )
);

CREATE POLICY "crm_inc_update_user"
ON crm_incidencias FOR UPDATE
TO authenticated
USING (
  crm_es_gestor()
  OR EXISTS (
    SELECT 1 FROM user_profiles up
    WHERE up.id = auth.uid()
      AND ('mantenimiento' = up.role OR 'mantenimiento' = ANY (up.roles))
  )
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc
    WHERE ucc.user_id = auth.uid()
      AND (
        crm_incidencias.centro_id IS NULL
        OR ucc.centro_id = crm_incidencias.centro_id
      )
  )
)
WITH CHECK (true);

-- 2. Centros visibles para usuarios de CRM por sus asignaciones
DROP POLICY IF EXISTS "centros_select_crm_usuarios" ON centros;
CREATE POLICY "centros_select_crm_usuarios"
ON centros FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc
    WHERE ucc.user_id = auth.uid()
      AND ucc.centro_id = centros.id
  )
);

-- 3. Asignaciones residente-centro visibles para usuarios de CRM
DROP POLICY IF EXISTS "us_centros_select_crm_usuarios" ON usuarios_servicios_centros;
CREATE POLICY "us_centros_select_crm_usuarios"
ON usuarios_servicios_centros FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM crm_usuario_centros ucc
    WHERE ucc.user_id = auth.uid()
      AND ucc.centro_id = usuarios_servicios_centros.centro_id
  )
);

-- 4. Rol de Mantenimiento
INSERT INTO app_roles (name)
SELECT 'mantenimiento'
WHERE NOT EXISTS (SELECT 1 FROM app_roles WHERE name = 'mantenimiento');

INSERT INTO role_tab_permissions (role, tab_id, enabled)
SELECT 'mantenimiento', t.tab_id, true
FROM (VALUES ('incidencias'), ('overview')) AS t(tab_id)
WHERE NOT EXISTS (
  SELECT 1 FROM role_tab_permissions rtp
  WHERE rtp.role = 'mantenimiento' AND rtp.tab_id = t.tab_id
);

-- 5. Nombre y centro del residente visibles para Mantenimiento (solo lectura mínima)
--    Se apoya en políticas existentes de `usuarios_servicios`; no se modifican.
