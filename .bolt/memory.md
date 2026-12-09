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
- **Acceso al CRM por centro automático**: el centro del empleado es su permiso CRM; alta/cambio de centro en ficha RRHH genera/actualiza el permiso solo (antes manual: 45 de 542 empleados con permiso; rellenado a 323).

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; UI formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel principal tipo CRM con **5 pestañas superiores**: Residentes, Incidencias, Actividades, Permisos, **Logs**; dentro de Residentes se accede al expediente por áreas.
- Listado de residentes: tarjetas clicables con búsqueda por nombre/DNI/código; clic abre ficha completa.
- Expediente por pestañas (50 pestañas en 5 áreas); formularios extensos; áreas profesionales registran entradas propias por residente.
- Botón "Añadir nota" en cabecera: buscador de residentes + textarea → observaciones generales del expediente.
- Calendario mensual para seguimientos (clic en día → vista del día con registros globales y por residente).
- Registros como tarjetas con editar/eliminar; avisos visibles si algo falla (sin fallos silenciosos).
- Perfil CRM-Residencias con color verde; botón de Derivación rojo y prominente, flujo modal en dos pasos (motivo → PIN).
- Permisos → sección Empleados: interruptores por centro por empleado; el centro "propio" del empleado no se puede quitar desde ahí (se cambia editando su ficha); se pueden añadir centros adicionales.

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas (4 políticas por tabla, verificada).
- CRM-Residencias como módulo paralelo: tablas nuevas, 50 pestañas internas, 20 perfiles profesionales, ~260 permisos.
- **Gestor de permisos** en pestaña Permisos (visible a supervisor, coordinador, admin, rrhh): Ver/Crear/Editar/Borrar por perfil y pestaña; restricción también en servidor. Incidencias y Actividades se adaptan a permisos del perfil.
- **v1.0.20**: pestaña **Logs** (auditoría de expedientes, admin/rrhh) y filtro por centros para supervisores/coordinadores mediante consulta protegida en servidor; existe pantalla de asignaciones de centros ya localizada.
- **Sincronización centro → permiso CRM (último trabajo)**: migración en BD que da de alta los centros que faltaban y mantiene el permiso actualizado al cambiar/dar de alta el centro de un empleado en RRHH; cubre a **todos los empleados**, no solo gestores (la sincronización previa solo cubría supervisores/coordinadores/admin).
- **Cambio de centros con función segura en servidor** (solo admin y RRHH); se reemplazó la escritura directa desde la pantalla. El panel pasa el estado actual y la función lo invierte (lógica de alternado verificada como correcta). La gestión manual queda disponible en Permisos → Empleados solo para admin/rrhh, con protección del centro propio del empleado.
- Derivaciones: tabla nueva con RLS; validación del PIN en servidor (guarda nombre del titular); PDF generado en cliente con nombre normalizado. Cambio de PIN requirió reemplazar la función remota (PostgreSQL no permite cambiar columnas devueltas sin DROP).
- Seguimiento diario: tabla nueva con autoría, RLS por permisos del módulo.
- Migraciones aplicadas directamente en la BD remota (no siempre hay archivos locales de migración).
- Corrección de fichajes: aprobación atómica en servidor creando el evento que falte; reparación histórica idempotente aplicada (0 pendientes).
- Fallos de compilación pueden quedar ocultos por recorte de salida; obtener el mensaje exacto antes de tocar código. La comprobación de tipos global arrastra errores antiguos en otros módulos; verificar solo archivos modificados.
- Versionado incremental en cada cambio (actual v1.0.20).

## Open questions & assumptions

- Pendiente que el usuario pruebe en pantalla: Permisos → Empleados como admin, y que un empleado de un centro vea sus residentes.
- Pendiente validación visual del usuario de: navegación del panel, derivación real (PIN + PDF), seguimiento diario con calendario, panel con pestañas + notas + gestor de permisos, y la pestaña Logs.
- Pendiente probar permisos con usuarios de cada perfil, y **la restricción de centros con un supervisor y un coordinador de centros distintos** para confirmar el alcance.
- Pendiente confirmar que el registro de derivaciones cubre estadísticas/auditoría.
- Falta confirmar que las horas de fichaje se ven bien para todos tras la corrección.
- Faltan por asignar los permisos por rol profesional a las áreas — incluida Seguimiento diario.
- Asumido que la relación supervisor/coordinador → empleados de fichajes está en una tabla/campo concreto (nombre sin confirmar); la asignación de centros usa una pantalla existente ya localizada.
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente definir si se requieren tests automatizados para las policies de RLS.
- Pendiente confirmar si el PDF de derivación cubre todo lo que el hospital requiere.
- Pendiente confirmar si el seguimiento diario necesita edición/borrado restringido o si la RLS actual es suficiente.
- Sin confirmar el volumen/retención esperado de la tabla de Logs ni si otros perfiles deberán consultarla.