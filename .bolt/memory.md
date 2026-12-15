# Project memory

## Product intent & audience

- Sistema de fichajes (control horario) y correcciones para **Gerontalia** (nombre de ejemplo; producto genérico), más módulo **CRM-Residencias** (expediente residencial completo, inspirado en Resiplus).
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes.
- Registro de perfiles de acceso como texto en el usuario; alta de perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos.
- **Derivación a urgencias**: botón rojo; registra derivación + descarga PDF imprimible. Dos modales: motivo → PIN (cualquier PIN activo de intranet). Trazabilidad con titular del PIN, fecha y hora.
- **Diario general**: sin selector de residente; calendario a la izquierda, anotaciones del día a la derecha, puesto y centro detectados automáticamente, PIN obligatorio validado en servidor. Notas antiguas de residentes intactas (tabla separada).
- **Logs** de expedientes (altas, cambios, eliminaciones), solo admin/RRHH.
- **Acceso al CRM por centro**: asignación automática solo al crear usuario (tabla `crm_usuario_centros`); después, manual desde Permisos → Empleados. Multicentro soportado.
- **Alta de residentes**: identificación obligatoria y única, validada en servidor.
- **Módulo Email (Admin → Ajustes)**: informe nocturno automático por responsable; incluye roles múltiples, no solo el rol principal.
- **Ficha de residente**: Fecha de alta y Fecha de baja en "Datos personales"; **la baja exige PIN** (pantalla y servidor).
- **Restaurar residentes borrados**: botón "Restaurar" (sección Borrados); exige PIN validado en servidor; solo perfiles gestores (`crm_es_gestor()`), respetando restricción de centros; log "Restaurado".

## Brand personality & voice

- Español, tono directo y profesional; UI formal.
- Mensajes claros de acciones/errores; sin fallos silenciosos (p. ej. "El PIN no es válido para tu usuario.").

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel tipo CRM con pestañas superiores; expediente por pestañas (50 en 5 áreas).
- Listado de residentes: tarjetas clicables con búsqueda por nombre/DNI/código.
- **Diario genérico**: calendario (mes + "Hoy") a la izquierda; anotaciones del día a la derecha como tarjetas con puesto, nombre, hora del autor y su tipo. Filtro de centros junto a "Nueva anotación"; filtra calendario y tarjetas a la vez. Orden **descendente**, también en el informe imprimible. Etiqueta verde del nombre del centro en las tarjetas.
- **Filtros de tipo bajo "Hoy"**: chips con contador pequeño de anotaciones nuevas del día/centro.
- **Selector de tipo**: cuadrícula de botones con estado verde activo (preferencia del usuario frente a dropdowns).
- **Nueva anotación multiselección (actual)**: tipos multiselección; cada tipo conserva su propio borrador. Botones con texto pendiente muestran etiqueta "Con texto"; contador de tipos preparados abajo. Un solo PIN al final guarda todas las anotaciones juntas.
- Perfil CRM-Residencias en verde; derivación roja y prominente en dos pasos.
- Permisos → Empleados: interruptores por centro por empleado.
- Formulario de edición de residente sin selector de centros, con nota explicativa.
- Modal de PIN para confirmar baja; restaurar con botón verde y modal de PIN personalizado.
- **Fichajes incompletos del día actual**: botón "Corregir" sustituido por texto **"Disponible mañana"**.

## Decisions, constraints & rationale

- Supabase con RLS en todas las tablas (4 políticas por tabla).
- CRM-Residencias paralelo: 50 pestañas, 20 perfiles, ~260 permisos; gestor Ver/Crear/Editar/Borrar por perfil y pestaña, también en servidor.
- **Correcciones de fichajes**: cada supervisor/coordinador solo ve y aprueba peticiones de sus centros (servidor). Sin autoaprobación: las propias las resuelve RRHH. Aprobación atómica con registro de quién validó.
- **Regla de corrección de fichajes (actual)**: una jornada incompleta (sin salida registrada) **no se puede corregir el mismo día**; el botón muestra "Disponible mañana" y se habilita al día siguiente. Si la jornada ya tiene entrada y salida, sí permite corregirse el mismo día. Días anteriores incompletos siempre corregibles.
- **Notificaciones por email (última decisión)**: ya no se envía correo cuando un trabajador solicita una corrección de fichajes; la petición solo aparece en el panel del supervisor/coordinador. El único correo automático es el **informe nocturno, fijado a la 1:00 (hora de Canarias)**, configurable desde Admin → Ajustes → Email. Sin otros disparadores de correo en BD.
- Derivaciones: tabla nueva con RLS; PIN validado en servidor; PDF en cliente.
- **Fechas alta/baja**: cambio de baja solo vía función remota que valida PIN y rol gestor (`crm_es_gestor()`); retirados permisos residuales de `anon` sobre esa columna.
- Edición de residentes no toca asignaciones de centro.
- **Diario**: tabla y función remota nuevas; PIN validado en servidor; permiso en gestor por perfil. Cada anotación guarda el centro de quien la crea; lectura restringida a centros asignados (admin/RRHH/supervisor/coordinador ven todos). Notas sin centro (antiguas) visibles para todos.
- **Tipos de anotación**: columna con validación en servidor; valores: Varios, Comportamiento, Actividad interna, Actividad externa, Enfermería. Notas previas = "Varios". Contadores por tipo para día/centro filtrados.
- **Guardado múltiple del Diario**: función remota atómica (valida tipos, PIN y centro antes de insertar; si algo falla no se guarda ninguna; tipos repetidos rechazados). Probado en servidor suplantando usuario real dentro de transacción deshecha.
- **Borrado de expedientes (corregido)**: el historial guarda nombre/datos del residente en la descripción en lugar de un enlace roto; eliminado registro duplicado.
- **Versionado**: número visible en la pantalla de acceso y en un archivo que la app consulta para detectar nuevas publicaciones (actualizar ambos en cada release). Historial de cambios incluido.
- Duplicados históricos: 7 parejas de residentes en BD, sin borrar/fusionar; pendiente revisión manual.
- Fallos de compilación pueden quedar ocultos por recorte de salida; verificar solo archivos modificados.
- Migraciones aplicadas directamente en BD remota.

## Open questions & assumptions

- **Pendiente que el usuario pruebe**: la nueva regla de corrección de fichajes ("Disponible mañana", corrección el mismo día si hay entrada y salida) y la eliminación del correo al solicitar corrección (debe aparecer en panel, sin aviso por email).
- Pendiente probar aprobación de peticiones por supervisor (Dolores, "Permanencia en el Hogar"): debe poder aprobar de su centro, no las de otros ni las propias.
- Pendiente probar el guardado múltiple del Diario en la interfaz (escritura en varios tipos, etiqueta "Con texto", PIN único, guardado atómico).
- Pendiente: confirmar informe de Miriam en Admin → Ajustes → Email; revisar los 7 duplicados; probar multicentro desde Permisos y que cambios en RRHH no afecten al CRM.
- Pendiente validar visualmente: navegación, derivación (PIN+PDF), Logs, alta/edición de residentes con DNI obligatorio, orden descendente del Diario, filtros de tipo, Diario general, restauración con PIN, baja con PIN.
- Pendiente probar permisos por perfil y restricción de centros con supervisor/coordinador de centros distintos.
- Falta asignar permisos por rol profesional a las demás áreas de la ficha.
- Sin confirmar: si el PDF de derivación cubre lo que el hospital requiere; si el Diario necesita edición/borrado restringido; si `rrhh_gerontalia` difiere de `rrhh`; nombre de la tabla/campo supervisor→empleados; necesidad de tests de RLS; volumen/retención de datos.