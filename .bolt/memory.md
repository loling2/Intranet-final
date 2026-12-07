# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia**.
- Módulo **CRM-Residencias**: perfil independiente que gestiona el expediente residencial completo del residente, inspirado en las pestañas de Resiplus.
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni su funcionamiento.
- Registro de perfiles de acceso: guardados como texto en el perfil del usuario; dar de alta un perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos de pestañas.
- **Derivación a urgencias**: botón rojo en la ficha; registra la derivación y descarga automáticamente un **PDF imprimible** para el hospital. Flujo en dos modales: motivo (precargado, editable) → **PIN** (válido cualquier PIN activo de la intranet, no solo del usuario conectado). Trazabilidad: titular del PIN, fecha y hora.
- **Seguimiento diario**: registros permanentes (turno, contenido, intervenciones, autor), pestaña global + dentro de la ficha; registros globales o vinculados a residente; visualización en calendario mensual.
- Panel de CRM-Residencias replicando el patrón del CRM general (residentes → clic abre expediente completo, añadir nota, permisos), ver v1.0.18 en Decisiones.

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; UI formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel principal tipo CRM con **4 pestañas superiores**: **Residentes, Incidencias, Actividades, Permisos**; dentro de Residentes se accede al expediente por áreas del residente.
- Listado de residentes: **patrón tipo CRM** — tarjetas clicables con búsqueda por nombre/DNI/código; clic abre ficha con toda la información.
- Expediente por pestañas (50 pestañas en 5 áreas: Expediente General, Área Médica, Enfermería y Cuidados, Áreas Profesionales, Trabajo Interdisciplinar); formularios extensos; áreas profesionales registran entradas propias por residente.
- Botón "Añadir nota" en cabecera del panel: buscador de residentes + textarea; guarda en observaciones generales del expediente.
- Patrón de calendario mensual para seguimientos (clic en día → vista del día con registros globales y por residente).
- Registros como tarjetas con editar/eliminar; avisos visibles si algo falla (sin fallos silenciosos).
- Perfil CRM-Residencias con **color verde**; botón de Derivación rojo y prominente, flujo modal en dos pasos (motivo → PIN).

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas (4 políticas por tabla, verificado).
- CRM-Residencias como módulo paralelo: tablas nuevas, 50 pestañas internas, **20 perfiles profesionales**, ~260 permisos.
- **v1.0.18**: panel superior con las 4 pestañas CRM; **gestor de permisos** en pestaña Permisos (solo visible a supervisor, coordinador, admin, rrhh) que permite marcar Ver/Crear/Editar/Borrar por perfil y pestaña; restricción aplicada también en servidor, no solo en UI. Incidencias y Actividades se adaptan a permisos del perfil. Notas se guardan en la tabla de observaciones existente del expediente.
- **Seguimiento diario**: tabla nueva con autoría, RLS por permisos del módulo; pestaña global + sección en ficha. Versión v1.0.17→v1.0.18 (incrementar en cada cambio).
- Derivaciones: tabla nueva con RLS; **validación del PIN en servidor** (guarda nombre del titular); PDF generado en cliente con nombre normalizado. El cambio de PIN en servidor requirió reemplazar la función remota (PostgreSQL no permite cambiar columnas devueltas sin DROP).
- Migraciones aplicadas **directamente en la base de datos remota** (no siempre hay archivos locales de migración).
- Corrección de fichajes: aprobación **atómica en servidor** creando el evento que falte; vista reconstruye propuestas aprobadas aunque falte un evento original. Reparación histórica idempotente de correcciones aprobadas sin eventos (58 entradas / 105 salidas → 0).
- Fallos de compilación pueden quedar ocultos por recorte de salida; obtener el mensaje exacto antes de tocar código. La comprobación de tipos global arrastra **errores antiguos en otros módulos**; verificar solo los archivos modificados.

## Open questions & assumptions

- Pendiente validación visual del usuario de: navegación del panel, derivación real (PIN + PDF), seguimiento diario con calendario, y el nuevo panel con 4 pestañas + notas + gestor de permisos.
- Pendiente probar permisos con usuarios de cada perfil (supervisor/coordinador/admin/rrhh vs. resto).
- Pendiente confirmar que el registro de derivaciones cubre las necesidades de estadísticas/auditoría.
- Falta confirmar que las horas de fichaje se ven bien para todos tras la corrección y reparación de datos.
- Faltan por asignar los permisos por rol profesional a las áreas — incluida la pestaña de Seguimiento diario.
- Asumido que la relación supervisor/coordinador → empleados del módulo de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente: definir si se requieren tests automatizados para las policies de RLS.
- Pendiente confirmar si el PDF de derivación cubre todo lo que el hospital requiere según la foto de referencia.
- Pendiente confirmar si el seguimiento diario necesita edición/borrado restringido (solo autor o roles concretos) o si la RLS actual es suficiente.