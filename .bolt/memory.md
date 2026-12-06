# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia**.
- Módulo **CRM-Residencias**: perfil independiente dentro del software, inspirado en las pestañas del software Resiplus. Gestionar el expediente residencial completo del residente (datos generales, contactos, estancias, enseres, documentación, medicina, enfermería, seguimientos, escalas, controles, cuidados, reuniones interdisciplinares, actividades, incidencias).
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni el funcionamiento actual.
- Mantener el concepto de pestañas y los permisos por perfil profesional (psicólogo, gerocultor, médico, enfermería, etc.).
- Registro de perfiles en la app: los perfiles de acceso se guardan como texto en el perfil del usuario; la creación de usuarios no restringe qué perfiles se pueden asignar (solo quién puede crearlos). Para dar de alta un perfil nuevo hay que tocar: migración en BD, selector de perfiles de usuario, conmutador de perfiles del login, panel de destino y gestor de permisos de pestañas.

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; la UI se mantiene formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- CRM-Residencias organizado en **49 pestañas** agrupadas por secciones (residentes, médicos, enfermería, psicología…), replicando la navegación por expediente de Resiplus.
- Nuevo panel CRM-Residencias creado; pestañas muestran placeholder "estructura creada" pendiente de pantallas de gestión.
- Perfil CRM-Residencias con **color verde característico** en el selector.
- Feedback visible en pantalla ante fallos (sin fallos silenciosos).
- Patrones a mantener: filtrado por rol/asignaciones, panel de gestión según permisos, conmutador de perfiles para admins.

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas.
- CRM-Residencias como módulo paralelo en Supabase: **25 tablas nuevas**, 49 pestañas, **20 perfiles profesionales**, **259 permisos** (ver/crear/editar/borrar por perfil). Verificado: RLS activo con 4 políticas por tabla (select/insert/update/delete).
- Las tablas CRM actuales y el funcionamiento existente no se han modificado.
- Perfil "CRM-Residencias" dado de alta como rol de acceso: migración BD, entrada en selector de usuarios, opción en conmutador de login, panel inicial y perfil integrado en Permisos de Pestañas (pestaña propia activable). Build verificado.
- Migrations vía archivos de migración; cambios verificados con build.

## Open questions & assumptions

- Las interfaces de gestión del módulo CRM-Residencias aún no existen (solo base de datos + panel con placeholders); queda construir las pantallas sobre sus tablas.
- Asumido que la relación supervisor/coordinador → empleados del módulo de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente: definir si se requieren tests automatizados para las policies de RLS (fichajes y CRM-Residencias).