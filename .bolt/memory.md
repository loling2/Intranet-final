# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia** (ver secciones previas del proyecto).
- Nuevo módulo **CRM-Residencias**: perfil independiente dentro del software, inspirado en las pestañas del software Resiplus (capturas aportadas por el usuario).
  - Objetivo: gestionar el expediente residencial completo del residente (datos generales, contactos, estancias, enseres, documentación, medicina, enfermería, seguimientos, escalas, controles, cuidados, reuniones interdisciplinares, actividades, incidencias).
  - Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni el funcionamiento actual.
  - Mantener el concepto de pestañas y los permisos por perfil profesional (psicólogo, gerocultor, médico, enfermería, etc.).

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; tratamiento cercano con el usuario ("primo" en su estilo, pero la UI se mantiene formal).
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Frontend: Vite + React; estilo visual alineado con la web existente del usuario (las nuevas pantallas deben adaptarse a ese estilo).
- Módulo organizado en **pestañas** (49 definidas) que replican la navegación por expediente del residencial.
- Feedback visible en pantalla ante fallos (sin fallos silenciosos).
- Patrones existentes a mantener: filtrado de datos según rol/asignaciones, panel de gestión accesible según permisos.

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas.
- CRM-Residencias aplicado en Supabase como módulo paralelo:
  - **25 tablas nuevas** (residentes, contactos, estancias, datos adicionales, enseres, documentos, medicina, tratamientos, sujeciones, escalas, controles, cuidados, seguimientos, reuniones interdisciplinares, actividades, incidencias, etc.).
  - **49 pestañas** organizadas.
  - **20 perfiles profesionales** (médico, enfermería, gerocultor, psicólogo, trabajador social, fisioterapeuta, supervisor, administración, recepción…).
  - **259 permisos iniciales**: por perfil, con operaciones separadas ver/crear/editar/borrar.
  - Verificado: todas las tablas con RLS activo y 4 políticas cada una (select/insert/update/delete).
- Las tablas CRM actuales y el funcionamiento existente no se han modificado.
- Migrations vía archivos de migración; cambios verificados con build.
- Pendiente de implementar: **pantallas/UI en el menú** para el nuevo módulo (solo se creó la base de datos).

## Open questions & assumptions

- No se han creado aún las interfaces del módulo CRM-Residencias; falta decidir ubicación en el menú y navegación.
- Asumido que la relación supervisor/coordinador → empleados del módulo de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente: definir si se requieren tests automatizados para las policies de RLS (fichajes y CRM-Residencias).