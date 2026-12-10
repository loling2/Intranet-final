# Project memory

## Product intent & audience

- Sistema de fichajes (control horario) y correcciones para **Gerontalia**, más módulo **CRM-Residencias** (expediente residencial completo, inspirado en Resiplus).
- Requisito clave: **todo con tablas nuevas**, sin reutilizar ni alterar las tablas CRM existentes.
- Registro de perfiles de acceso como texto en el usuario; alta de perfil nuevo requiere tocar migración BD, selector de perfiles, conmutador de login, panel de destino y gestor de permisos.
- **Derivación a urgencias**: botón rojo; registra derivación + descarga PDF imprimible. Dos modales: motivo → PIN (cualquier PIN activo de intranet). Trazabilidad con titular del PIN, fecha y hora.
- **Diario del residente**: accesible como **pestaña principal junto a Residentes** (con selector de residente antes del calendario) y también dentro de la ficha (pestaña "Diario"). Calendario mensual con puntito en días con anotaciones, notas visibles para todos (no separadas por profesión), autor + puesto + hora; nueva anotación toma el día seleccionado y el puesto del usuario; **PIN obligatorio validado en servidor**. Registrada en gestor de permisos por perfil.
- **Logs** de expedientes (altas, cambios, eliminaciones), solo admin/RRHH.
- **Restricción por centros** para supervisores/coordinadores, aplicada en servidor.
- **Acceso al CRM por centro**: asignación automática solo al crear usuario; después, manual desde Permisos → Empleados. Multicentro soportado.
- **Alta de residentes**: identificación obligatoria y única, validada en servidor.
- **Módulo Email (Admin → Ajustes)**: informe nocturno automático por responsable; incluye roles múltiples, no solo el rol principal.
- **Ficha de residente (CRM antiguo)**: campos **Fecha de alta** y **Fecha de baja** en "Datos personales"; **la baja exige PIN** (pantalla y servidor).

## Brand personality & voice

- Español, tono directo y profesional; UI formal.
- Mensajes claros de acciones/errores; sin fallos silenciosos (p. ej. "El PIN no es válido para tu usuario.").

## Visual design & UX direction

- Vite + React; estilo alineado con la web existente del usuario.
- Panel tipo CRM con pestañas superiores (Residentes, **Diario** al lado de Residentes, Incidencias, Actividades, Permisos, Logs); expediente por pestañas (50 en 5 áreas).
- Listado de residentes: tarjetas clicables con búsqueda por nombre/DNI/código.
- Diario como pestaña principal: selector/buscador de residente → calendario a la izquierda (navegación de mes + "Hoy"), anotaciones del día a la derecha como tarjetas con puesto, nombre y hora del autor.
- Perfil CRM-Residencias en verde; botón de derivación rojo y prominente, modal en dos pasos.
- Permisos → Empleados: interruptores por centro por empleado.
- Formulario de edición de residente sin selector de centros, con nota explicativa.
- Aviso modal de PIN para confirmar la fecha de baja en la ficha.

## Decisions, constraints & rationale

- Supabase con RLS en todas las tablas (4 políticas por tabla, verificada).
- CRM-Residencias paralelo: 50 pestañas, 20 perfiles profesionales, ~260 permisos; gestor de permisos Ver/Crear/Editar/Borrar por perfil y pestaña, también en servidor.
- **v1.0.20**: Logs + filtro por centros en servidor.
- Derivaciones: tabla nueva con RLS; PIN validado en servidor; PDF en cliente. Cambio de PIN requirió DROP/recreación de la función remota.
- Corrección de fichajes: aprobación atómica en servidor; reparación histórica idempotente aplicada.
- **v1.0.21 aprox.**: informe Email y vista de supervisor con roles múltiples (caso Miriam, Residencia Ciudad de Tacoronte).
- **Fechas alta/baja**: cambio de fecha de baja solo vía función remota que valida PIN y rol gestor (admin/RRHH/supervisor); retirados permisos residuales de `anon` sobre esa columna.
- Edición de residentes no toca asignaciones de centro.
- **Diario**: migración BD nueva + módulo UI sin tocar lo existente; PIN validado en servidor; permiso integrado en gestor por perfil. Pestaña principal añadida a la lista de pestañas superiores (lista distinta de las pestañas internas de la ficha), con permiso verificado como no duplicado.
- Duplicados históricos: 7 parejas de residentes en BD, sin borrar/fusionar; pendiente revisión manual.
- Fallos de compilación pueden quedar ocultos por recorte de salida; verificar solo archivos modificados.
- Versionado incremental en cada cambio; migraciones aplicadas directamente en BD remota.

## Open questions & assumptions

- **Pendiente que el usuario pruebe**: pestaña principal Diario (selector de residente + calendario + anotación con PIN) y la pestaña Diario dentro de la ficha; editar residente y fecha de baja con PIN.
- Pendiente: confirmar informe de Miriam en Admin → Ajustes → Email; revisar los 7 duplicados; probar multicentro desde Permisos y que cambios en RRHH no afecten al CRM.
- Pendiente validar visualmente: navegación, derivación (PIN+PDF), Logs, alta/edición de residentes con DNI obligatorio.
- Pendiente probar permisos por perfil y restricción de centros con supervisor/coordinador de centros distintos.
- Falta asignar permisos por rol profesional a las demás áreas de la ficha.
- Sin confirmar: si el PDF de derivación cubre lo que el hospital requiere; si el Diario necesita edición/borrado restringido (ahora visible para todos, sin borrado mencionado); si `rrhh_gerontalia` difiere de `rrhh`; nombre de la tabla/campo supervisor→empleados; necesidad de tests de RLS; volumen/retención de datos.