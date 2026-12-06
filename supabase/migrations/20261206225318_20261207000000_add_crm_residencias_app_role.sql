/*
# Alta del perfil de acceso "CRM-Residencias"

1. Objetivo
- El perfil CRM-Residencias (creado con sus 25 tablas propias) no aparecia en el
  selector de perfiles de acceso de Gestion de Usuarios porque no existia como
  rol de aplicacion. Esta migracion lo da de alta en el catalogo `app_roles`.

2. Cambios
- `app_roles`: se inserta la fila 'crm_residencias' (idempotente con
  ON CONFLICT DO NOTHING). La columna `role` de `user_profiles` es texto libre
  sin FK, por lo que no hace falta nada mas en BD.

3. Seguridad
- No se crean tablas ni policies. `app_roles` es solo un catalogo informativo.
- Los permisos finos del panel ya estan cubiertos por las funciones
  SECURITY DEFINER de crm_residencias_* aplicadas en la migracion anterior.
*/

INSERT INTO app_roles (name, description)
VALUES ('crm_residencias', 'Acceso al panel CRM-Residencias')
ON CONFLICT (name) DO NOTHING;
