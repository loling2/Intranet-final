# Project memory

## Product intent & audience

- Producto principal: sistema de fichajes (control horario) y gestión de correcciones para **Gerontalia**.
- Módulo **CRM-Residencias**: perfil independiente que gestiona el expediente residencial completo del residente, inspirado en las pestañas de Resiplus.
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes ni su funcionamiento.
- Mantener el concepto de pestañas y los permisos por perfil profesional (psicólogo, gerocultor, médico, enfermería, etc.).
- Registro de perfiles de acceso: guardados como texto en el perfil del usuario; dar de alta un perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos de pestañas.
- Funcionalidad **Derivación a urgencias**: botón rojo "Derivación" en la ficha del residente; registra la derivación y descarga automáticamente un **PDF imprimible** para el hospital (datos personales, centro, contactos, alergias, patologías, medicación, sujeciones, observaciones).
- Flujo de derivación en dos pasos: modal 1) campo motivo (precargado "Derivación a urgencias", editable) + botón "Confirmar"; modal 2) solicitud de **PIN**. Se acepta **cualquier PIN activo de la intranet** (no hace falta que sea del usuario conectado).
- Toda derivación genera **trazabilidad**: nombre del titular del PIN usado, fecha y hora (para estadísticas/auditoría de quién imprimió).
- **Seguimiento diario** (nuevo, en CRM-Residencias): registros permanentes con turno, contenido, intervenciones y autor. Doble acceso: pestaña global (área general) y dentro de la ficha de cada residente. Los registros pueden ser globales o vinculados a un residente; al crear desde lo global se busca y selecciona al residente antes de guardar, y el registro aparece también en su seguimiento individual. Visualización en **calendario mensual**: al pulsar un día se ven los registros globales y por residente de ese día.

## Brand personality & voice

- Comunicación interna en español, tono directo y profesional; UI formal.
- Mensajes de UI claros sobre acciones (aprobar, rechazar, errores, confirmaciones).

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- CRM-Residencias con **50 pestañas** agrupadas en **5 áreas**: Expediente General, Área Médica, Enfermería y Cuidados, Áreas Profesionales, Trabajo Interdisciplinar.
- Navegación de dos niveles: **una única barra superior de áreas**; al pulsar un área se muestran solo sus pestañas. Barra adaptable a móvil con desplazamiento horizontal. Orden y permisos de pestañas intactos.
- Listado de residentes: **patrón tipo CRM** — listado navegable de usuarios; clic en residente abre su ficha con toda la información. Búsqueda por nombre/DNI/código en tarjetas clicables.
- Expediente por pestañas con formularios extensos; áreas profesionales registran entradas propias por residente.
- **Patrón de calendario mensual** para seguimientos (reutilizado del CRM general): clic en día → vista del día con registros globales y por residente; cada registro muestra turno, contenido, intervenciones y autor.
- Patrón de registros: tarjetas con editar/eliminar; avisos visibles si algo falla (sin fallos silenciosos).
- Perfil CRM-Residencias con **color verde**; botón de Derivación rojo y prominente, flujo modal en dos pasos (motivo → PIN).

## Decisions, constraints & rationale

- Backend: Supabase con RLS en todas las tablas (4 políticas por tabla, verificado).
- CRM-Residencias como módulo paralelo: tablas nuevas, 50 pestañas, **20 perfiles profesionales**, ~260 permisos.
- **Seguimiento diario**: tabla nueva con autoría, registros globales o vinculados a residente, y RLS respetando los permisos del módulo. Implementado como pestaña global + sección dentro de la ficha del residente. Versión actual: **v1.0.17** (incrementar en siguiente cambio).
- Derivaciones: tabla nueva con RLS; **validación del PIN en servidor** (cualquier PIN activo de la intranet, guarda el nombre de su titular); PDF generado en cliente con nombre normalizado.
- El cambio de PIN en servidor requirió reemplazar la función remota (PostgreSQL no permite cambiar columnas devueltas sin DROP); respuesta compatible y nombre guardado sin alterar datos previos.
- Migraciones aplicadas **directamente en la base de datos remota** (no siempre se crean archivos locales de migración).
- Corrección de fichajes: aprobación **atómica en servidor** creando el evento de entrada/salida que falte; la vista reconstruye propuestas aprobadas aunque falte un evento original.
- Reparación histórica idempotente de correcciones aprobadas sin eventos (58 entradas / 105 salidas → 0), vinculando solicitudes antiguas por cuenta del trabajador sin sobrescribir horas originales.
- Fallos de compilación pueden quedar ocultos por recorte de salida; obtener el mensaje exacto antes de tocar código. La comprobación de tipos global arrastra **errores antiguos en otros módulos**; verificar solo tipos/estilo de los archivos modificados.

## Open questions & assumptions

- La interfaz construida aún no ha sido validada visualmente por el usuario (navegación por áreas, derivación real con PIN + PDF, y el nuevo seguimiento diario con calendario).
- Pendiente confirmar que el registro de derivaciones (nombre por PIN + fecha/hora) cubre las necesidades de estadísticas/auditoría.
- Falta confirmar que las horas de fichaje ya se ven bien para todos tras la corrección y reparación de datos.
- Faltan por asignar los permisos por rol profesional a las áreas (psicología, trabajo social, fisioterapia…) — incluida la nueva pestaña de Seguimiento diario.
- Asumido que la relación supervisor/coordinador → empleados del módulo de fichajes está en una tabla/campo concreto (nombre sin confirmar).
- Sin documentar si `rrhh_gerontalia` difiere funcionalmente de `rrhh` más allá del alcance de sociedades.
- Pendiente: definir si se requieren tests automatizados para las policies de RLS.
- Pendiente confirmar si el contenido del PDF de derivación cubre todo lo que el hospital requiere según la foto de referencia.
- Pendiente confirmar si el seguimiento diario necesita edición/borrado con restricciones (p. ej. solo el autor o roles concretos) o si la RLS actual de permisos del módulo es suficiente.