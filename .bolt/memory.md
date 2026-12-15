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
- **Ficha de residente (CRM antiguo)**: campos **Fecha de alta** y **Fecha de baja** en "Datos personales"; **la baja exige PIN** (pantalla y servidor).
- **Restaurar residentes borrados**: botón "Restaurar" en tarjeta y ficha (sección Borrados); exige PIN validado en servidor; solo perfiles gestores (`crm_es_gestor()`), respetando restricción de centros; registro en Logs con etiqueta "Restaurado".

## Brand personality & voice

- Español, tono directo y profesional; UI formal.
- Mensajes claros de acciones/errores; sin fallos silenciosos (p. ej. "El PIN no es válido para tu usuario.").

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel tipo CRM con pestañas superiores (Residentes, Diario, Incidencias, Actividades, Permisos, Logs); expediente por pestañas (50 en 5 áreas).
- Listado de residentes: tarjetas clicables con búsqueda por nombre/DNI/código.
- **Diario genérico**: calendario (mes + "Hoy") a la izquierda; anotaciones del día a la derecha como tarjetas con puesto, nombre, hora del autor y su tipo. **Filtro de centros** arriba a la derecha junto a "Nueva anotación"; filtra calendario y tarjetas a la vez. Orden **descendente** (nuevas primero), también en el informe imprimible.
- **Tarjetas del Diario** con etiqueta verde del nombre del centro.
- **Filtros de tipo bajo "Hoy"**: pestañas/chips con **contador pequeño** de anotaciones nuevas del día/centro seleccionado.
- **Selector de tipo en el formulario**: cuadrícula de **botones** (no desplegable); el seleccionado se marca en **verde**. Preferencia del usuario: botones con estado verde activo en lugar de dropdowns.
- Perfil CRM-Residencias en verde; botón de derivación rojo y prominente, modal en dos pasos.
- Permisos → Empleados: interruptores por centro por empleado.
- Formulario de edición de residente sin selector de centros, con nota explicativa.
- Aviso modal de PIN para confirmar la fecha de baja en la ficha.
- **Restaurar**: botón verde con flecha circular en tarjetas de Borrados y en ficha junto al estado "Borrado"; modal de PIN con mensaje personalizado.

## Decisions, constraints & rationale

- Supabase con RLS en todas las tablas (4 políticas por tabla, verificada).
- CRM-Residencias paralelo: 50 pestañas, 20 perfiles profesionales, ~260 permisos; gestor de permisos Ver/Crear/Editar/Borrar por perfil y pestaña, también en servidor.
- **Correcciones de fichajes**: cada supervisor/coordinador solo ve y aprueba peticiones de empleados de sus centros asignados (aplicado en servidor). Sin autoaprobación: las peticiones propias de un supervisor las resuelve RRHH. La aprobación aplica el cambio de horario de forma atómica, registrando quién validó.
- Derivaciones: tabla nueva con RLS; PIN validado en servidor; PDF en cliente.
- **v1.0.22**: tarjetas del Diario con nombre de centro; orden descendente; restauración de residentes borrados (PIN y permisos en servidor, log "Restaurado"); compilaciones verificadas (solo avisos de tamaño de bundle preexistentes).
- **v1.0.21 aprox.**: informe Email y vista de supervisor con roles múltiples (caso Miriam, Residencia Ciudad de Tacoronte).
- **Fechas alta/baja**: cambio de fecha de baja solo vía función remota que valida PIN y rol gestor (usa `crm_es_gestor()`); retirados permisos residuales de `anon` sobre esa columna.
- Edición de residentes no toca asignaciones de centro.
- **Diario**: tabla y función remota nuevas; PIN validado en servidor; permiso integrado en gestor por perfil. Cada anotación guarda el **centro** de quien la crea; lectura restringida en servidor a los centros asignados (gestores admin/RRHH/supervisor/coordinador ven todos). Notas sin centro (antiguas) siguen visibles para todos.
- **Tipos de anotación del Diario**: columna de tipo con validación en servidor; valores: Varios, Comportamiento, Actividad interna, Actividad externa, **y Enfermería (añadido recientemente)**: aparece como filtro con contador, en el formulario de creación y en la impresión del día; la BD valida el tipo para evitar registros inválidos. Notas previas se tratan como "Varios". Contadores por tipo para el día y centro filtrados.
- **Borrado de expedientes (corregido)**: el historial automático apuntaba al residente recién eliminado, cancelando el borrado. Corregido en BD: el historial guarda nombre/datos del residente en la descripción en lugar de un enlace roto; eliminado un registro duplicado. Probado de punta a punta.
- **Versionado**: número visible en la pantalla de acceso y en un archivo que la app consulta para detectar nuevas publicaciones (actualizar ambos en cada release). Historial de cambios incluido.
- Duplicados históricos: 7 parejas de residentes en BD, sin borrar/fusionar; pendiente revisión manual.
- Fallos de compilación pueden quedar ocultos por recorte de salida; verificar solo archivos modificados.
- Migraciones aplicadas directamente en BD remota.

## Open questions & assumptions

- **Pendiente que el usuario pruebe**: que un supervisor (p. ej. Dolores, centro "Permanencia en el Hogar") apruebe una petición de un empleado de su centro (debe funcionar) y que no pueda aprobar peticiones de otros centros ni las suyas propias (quedan para RRHH).
- Pendiente: confirmar informe de Miriam en Admin → Ajustes → Email; revisar los 7 duplicados; probar multicentro desde Permisos y que cambios en RRHH no afecten al CRM.
- Pendiente validar visualmente: navegación, derivación (PIN+PDF), Logs, alta/edición de residentes con DNI obligatorio, orden descendente del Diario, tarjetas con centro, filtros de tipo (incluido Enfermería), Diario general, restauración con PIN, fecha de baja con PIN.
- Pendiente probar permisos por perfil y restricción de centros con supervisor/coordinador de centros distintos.
- Falta asignar permisos por rol profesional a las demás áreas de la ficha.
- Sin confirmar: si el PDF de derivación cubre lo que el hospital requiere; si el Diario necesita edición/borrado restringido; si `rrhh_gerontalia` difiere de `rrhh`; nombre de la tabla/campo supervisor→empleados; necesidad de tests de RLS; volumen/retención de datos.