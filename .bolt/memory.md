# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia**.
- Módulo **CRM-Residencias**: perfil independiente que gestiona el expediente residencial completo del residente, inspirado en las pestañas de Resiplus.
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni su funcionamiento.
- Registro de perfiles de acceso: guardados como texto en el perfil del usuario; dar de alta un perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos de pestañas.
- **Derivación a urgencias**: botón rojo en la ficha; registra la derivación y descarga automáticamente un **PDF imprimible** para el hospital. Flujo en dos modales: motivo (precargado, editable) → **PIN** (válido cualquier PIN activo de la intranet). Trazabilidad: titular del PIN, fecha y hora.
- **Seguimiento diario**: registros permanentes (turno, contenido, intervenciones, autor), pestaña global + dentro de la ficha; visualización en calendario mensual.
- **Logs**: pestaña en CRM-Residencias que registra altas, modificaciones, cambios de estado y eliminaciones de expedientes; visible solo para administración y RRHH (v1.0.20).
- **Restricción por centros**: cada supervisor y coordinador solo ve los empleados de sus centros asignados, aplicada en servidor (no solo UI).
- **Acceso al CRM por centro**: al crear un usuario se le activa el CRM con su centro. Los gestores (supervisor, coordinador, admin, RRHH) asignan/retiran centros manualmente desde Permisos → Empleados; cambios de centro en RRHH no afectan al CRM. Un empleado puede tener **varios centros** y verá los residentes de todos.
- **Alta de residentes**: identificación (DNI/NIE/pasaporte) obligatoria y **única**, validada en servidor de forma normalizada. Mensaje de duplicado: "Ya existe un residente con esa identificación."
- **Edición de residentes** no toca asignaciones de centro (solo datos del residente); centros se gestionan únicamente desde Permisos.
- **Módulo Email (Admin → Ajustes → Email)**: tabla "Informe por responsable" + informe automático nocturno con prueba de envío; lista centros por responsable (roles supervisor/RRHH/prevención) y envía informe por responsable a cada uno.

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; UI formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones); sin fallos silenciosos.

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel principal tipo CRM con **5 pestañas superiores**: Residentes, Incidencias, Actividades, Permisos, **Logs**; dentro de Residentes se accede al expediente por áreas.
- Listado de residentes: tarjetas clicables con búsqueda por nombre/DNI/código; clic abre ficha completa.
- Expediente por pestañas (50 pestañas en 5 áreas); formularios extensos; áreas profesionales registran entradas propias por residente.
- Botón "Añadir nota" en cabecera: buscador de residentes + textarea → observaciones generales del expediente.
- Calendario mensual para seguimientos (clic en día → vista del día con registros globales y por residente).
- Registros como tarjetas con editar/eliminar; avisos visibles si algo falla.
- Perfil CRM-Residencias con color verde; botón de Derivación rojo y prominente, flujo modal en dos pasos (motivo → PIN).
- Permisos → Empleados: interruptores por centro por empleado; texto de pantalla refleja asignación manual por gestores y multicentro.
- Formulario de edición de residente sin selector de centros, con nota explicativa de que se administran desde Permisos.

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas (4 políticas por tabla, verificada).
- CRM-Residencias como módulo paralelo: tablas nuevas, 50 pestañas internas, 20 perfiles profesionales, ~260 permisos.
- **Gestor de permisos** en pestaña Permisos (supervisor, coordinador, admin, rrhh): Ver/Crear/Editar/Borrar por perfil y pestaña; restricción también en servidor. Incidencias y Actividades se adaptan a permisos del perfil.
- **v1.0.20**: pestaña **Logs** (auditoría, admin/rrhh) y filtro por centros para supervisores/coordinadores mediante consulta protegida en servidor.
- **Sincronización centro → permiso CRM**: el trigger automático solo aplica **al crear el usuario**; cambios posteriores son manuales desde Permisos → Empleados. Función de asignación en servidor abierta a supervisor, coordinador, admin y RRHH.
- Derivaciones: tabla nueva con RLS; validación del PIN en servidor (guarda nombre del titular); PDF generado en cliente con nombre normalizado. Cambio de PIN requirió reemplazar la función remota (PostgreSQL no permite cambiar columnas devueltas sin DROP).
- Seguimiento diario: tabla nueva con autoría, RLS por permisos del módulo.
- Migraciones aplicadas directamente en la BD remota (no siempre hay archivos locales de migración).
- Corrección de fichajes: aprobación atómica en servidor creando el evento que falte; reparación histórica idempotente aplicada (0 pendientes).
- **Última sesión (v1.0.21 aprox.)**: corregido que pantalla Email, informe nocturno y vista del propio supervisor solo miraran el **rol principal** del usuario. Ahora incluyen usuarios con supervisor/RRHH/prevención entre sus **roles múltiples** (caso Miriam, responsable de Residencia Ciudad de Tacoronte con rol principal `crm_residencias`). Arreglos en: tabla "Informe por responsable" de EmailModule, función remota del informe nocturno + prueba de envío, y cargador de centros de la vista del supervisor. Función desplegada; compilación limpia.
- **Edición de residentes**: ya no borra/crea asignaciones de centro (evita que un fallo deje al residente sin centro y desaparezca del listado); unicidad de identificación aplicada en servidor mediante función de alta.
- **Duplicados históricos**: 7 parejas de residentes duplicados en BD; no se borraron/fusionaron para no perder datos; pendiente revisión manual del usuario.
- Fallos de compilación pueden quedar ocultos por recorte de salida; obtener el mensaje exacto antes de tocar código. La comprobación de tipos global arrastra errores antiguos en otros módulos; verificar solo archivos modificados.
- Versionado incremental en cada cambio.

## Open questions & assumptions

- Pendiente que el usuario confirme en Admin → Ajustes → Email que el centro de Miriam aparece en el informe por responsable.
- Pendiente que el usuario revise manualmente las **7 parejas de residentes duplicados** (posible fusión conjunta).
- Pendiente que el usuario pruebe: cambiar el centro de un empleado en RRHH y verificar que el CRM no se modifica, y añadir/quitar centros desde Permisos (multicentro).
- Pendiente validar visualmente: navegación del panel, derivación real (PIN + PDF), seguimiento diario con calendario, pestaña Logs, y el flujo de alta/edición de residentes con DNI obligatorio.
- Pendiente probar permisos con usuarios de cada perfil, y la restricción de centros con un supervisor y un coordinador de centros distintos.
- Pendiente confirmar que el registro de derivaciones cubre estadísticas/auditoría.
- Falta confirmar que las horas de fichaje se ven bien para todos tras la corrección.
- Faltan por asignar los permisos por rol profesional a las áreas — incluida Seguimiento diario.
- Asumido que la relación supervisor/coordinador → empleados de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente definir si se requieren tests automatizados para las policies de RLS.
- Pendiente confirmar si el PDF de derivación cubre todo lo que el hospital requiere.
- Pendiente confirmar si el seguimiento diario necesita edición/borrado restringido o si la RLS actual es suficiente.
- Sin confirmar el volumen/retención espe…