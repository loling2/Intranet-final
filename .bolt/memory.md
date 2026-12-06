# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia**.
- Módulo **CRM-Residencias**: perfil independiente que gestiona el expediente residencial completo del residente, inspirado en las pestañas de Resiplus.
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni su funcionamiento.
- Mantener el concepto de pestañas y los permisos por perfil profesional (psicólogo, gerocultor, médico, enfermería, etc.).
- Registro de perfiles de acceso: guardados como texto en el perfil del usuario; dar de alta un perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos de pestañas.
- Nueva funcionalidad **Derivación a urgencias**: botón rojo "Derivación" en la ficha del residente; pide motivo + PIN de fichaje del usuario, registra la derivación y descarga automáticamente un **PDF imprimible** con la información necesaria para el hospital (datos personales, centro, contactos, dirección, alergias, patologías, medicación, tratamientos, sujeciones, observaciones).

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; UI formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- CRM-Residencias con **49 pestañas** agrupadas por secciones (residentes, médicos, enfermería, psicología…).
- Listado de residentes en tarjetas clicables con búsqueda por nombre/DNI/código, botón de nuevo residente y ficha de alta/edición con campos extensos (centro, código, DNI, Seguridad Social, CIP, tipología, habitación, cama, fechas…).
- Expediente por pestañas: todas permiten introducir/editar datos con formularios extensos (contactos, estancias, enseres, datos adicionales, documentos, informes médicos, tratamientos con pauta, sujeciones, escalas, seguimientos, controles, cuidados, reuniones/plan de atención, actividades, incidencias).
- Áreas profesionales (psicología, trabajo social, fisioterapia…) registran entradas propias por residente.
- Patrón de registros: tarjetas con editar/eliminar, avisos visibles si algo falla (sin fallos silenciosos).
- Perfil CRM-Residencias con **color verde** en el selector.
- Botón de Derivación: rojo, prominente en la ficha del residente; flujo modal con motivo + PIN antes de generar el informe.
- Mantener: cambiador de perfiles para admins, cambiador de sociedad, cambio de contraseña, filtrado por rol/asignaciones.

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas (4 políticas por tabla, verificado).
- CRM-Residencias como módulo paralelo: **25 tablas nuevas**, 49 pestañas, **20 perfiles profesionales**, **259 permisos** (ver/crear/editar/borrar por perfil).
- Tablas CRM actuales y funcionamiento existente sin modificar.
- Perfil "CRM-Residencias" dado de alta como rol de acceso en toda la cadena (BD, selector, login, panel, permisos).
- Derivaciones: tabla nueva con RLS; **validación del PIN en servidor** (no solo cliente) antes de registrar el evento; PDF generado en cliente con nombre de archivo normalizado. Versión actual: **v1.0.17**.
- Migrations vía archivos de migración idempotentes; cambios verificados con build (ojo: fallos de compilación pueden quedar ocultos por recorte de salida; obtener mensaje exacto antes de tocar código).

## Open questions & assumptions

- La interfaz construida aún no ha sido validada visualmente por el usuario en la vista previa (incluida la prueba de una derivación real con PIN y PDF).
- Faltan por asignar los permisos por rol profesional a las áreas (psicología, trabajo social, fisioterapia…).
- Asumido que la relación supervisor/coordinador → empleados del módulo de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente: definir si se requieren tests automatizados para las policies de RLS (fichajes, CRM-Residencias y derivaciones).
- Pendiente confirmar si el contenido del PDF de derivación cubre todo lo que el hospital requiere según la foto de referencia.