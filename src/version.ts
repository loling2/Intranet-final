export const APP_VERSION = 'v1.0.24';

export const VERSION_HISTORY: { version: string; date: string; changes: string[] }[] = [
  {
    version: 'v1.0.24',
    date: '2026-12-29',
    changes: [
      'Botón "+" para duplicar una toma de medicación en otra tanda visible de nuevo',
      'Limpieza forzada de caché del navegador y recarga automática una vez por sesión al detectar versión nueva',
    ],
  },
  {
    version: 'v1.0.23',
    date: '2026-12-10',
    changes: [
      'La web consulta la última versión publicada al abrirse y recarga automáticamente cuando hay cambios',
      'version.json queda protegido contra cachés antiguas',
    ],
  },
  {
    version: 'v1.0.22',
    date: '2026-12-10',
    changes: [
      'El Diario general muestra el centro de cada anotación para diferenciar registros con el mismo contenido',
      'Informe imprimible del día seleccionado agrupado por tipo de anotación',
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-09-10',
    changes: [
      'Sistema de fichajes con alternancia automática entrada/salida',
      'Informe agrupado por ID de empleado (no por nombre)',
      'Confirmación correcta del tipo de fichaje registrado',
      'GPS con timeout de 15 segundos',
    ],
  },
  {
    version: 'v1.0.1',
    date: '2026-09-10',
    changes: [
      'Versión visible en pantalla de acceso, kiosco y registro de jornada',
      'Historial de versiones accesible para verificar si el trabajador tiene la última',
    ],
  },
  {
    version: 'v1.0.2',
    date: '2026-09-10',
    changes: [
      'Cálculo correcto de turnos nocturnos consecutivos',
      'Horas totales mostradas en el día de la salida del turno',
    ],
  },
  {
    version: 'v1.0.6',
    date: '2026-12-02',
    changes: [
      'Actualización general del portal y renovación del identificador de versión',
      'Mejoras en la actualización de archivos almacenados en caché',
    ],
  },
  {
    version: 'v1.0.7',
    date: '2026-12-02',
    changes: [
      'Mensaje claro cuando una presentación interactiva no puede previsualizarse en el navegador',
      'Descarga conservada como alternativa para abrirla con PowerPoint',
    ],
  },
  {
    version: 'v1.0.8',
    date: '2026-12-02',
    changes: [
      'Descarga visible cuando el visor no puede interpretar una presentación válida',
      'Corrección del manifiesto para aplicar correctamente el nombre Portal de Empleados Resican',
    ],
  },
  {
    version: 'v1.0.9',
    date: '2026-12-02',
    changes: [
      'Modo de pantalla completa para visualizar presentaciones en móviles',
      'Botones grandes de navegación entre diapositivas en pantalla completa',
    ],
  },
  {
    version: 'v1.0.11',
    date: '2026-12-04',
    changes: [
      'PIN de fichaje únicos: no puede repetirse entre personas aunque sean de sociedades distintas',
      'La generación automática descarta los PIN ya en uso antes de proponer uno',
    ],
  },
  {
    version: 'v1.0.10',
    date: '2026-12-04',
    changes: [
      'Los PIN de fichaje ahora funcionan igual en todos los puntos de fichaje (kiosco, movilidad y web)',
      'Confirmación previa antes de guardar un PIN generado automáticamente',
    ],
  },
  {
    version: 'v1.0.12',
    date: '2026-12-04',
    changes: [
      'Botón de editar carpeta PRL más visible para modificar sus tags de acceso',
      'Certificados de formación guardados y descargables correctamente',
      'Mensaje visible cuando un certificado no está vinculado a un curso',
    ],
  },
  {
    version: 'v1.0.13',
    date: '2026-12-04',
    changes: [
      'Descarga de certificados corregida al consultar el empleado seleccionado',
      'Eliminada la ambigüedad de la consulta de documentos PRL',
    ],
  },
  {
    version: 'v1.0.14',
    date: '2026-12-04',
    changes: [
      'Los diplomas muestran la sociedad principal del trabajador',
      'Logo de la sociedad incorporado al certificado PDF',
    ],
  },
  {
    version: 'v1.0.21',
    date: '2026-12-07',
    changes: [
      'RRHH y administración recuperan la visibilidad de fichajes y peticiones de corrección',
      'Supervisores y coordinadores pueden revisar y validar las peticiones de sus centros con alcance protegido en servidor',
    ],
  },
  {
    version: 'v1.0.20',
    date: '2026-12-07',
    changes: [
      'Logs de CRM-Residencias con altas, actualizaciones, cambios de estado y borrados de expedientes',
      'Supervisores y coordinadores solo consultan los empleados pertenecientes a sus centros asignados',
    ],
  },
  {
    version: 'v1.0.19',
    date: '2026-12-07',
    changes: [
      'CRM-Residencias ampliado con las pestañas del CRM: Actas, Tratamientos, Estadísticas, Ayuda y nueva pestaña Calendario y notas',
      'Listado de residentes paginado de 15 en 15 con botones numerados en CRM y CRM-Residencias',
      'Documentos de CRM-Residencias organizados en carpetas por puesto de trabajo más carpeta General: cada profesional solo ve la suya y la General, y se crean automáticamente al dar de alta un residente',
    ],
  },
  {
    version: 'v1.0.18',
    date: '2026-12-07',
    changes: [
      'CRM-Residencias con panel principal de pestañas: Residentes, Incidencias, Actividades y Permisos',
      'Botón Añadir nota con buscador rápido de residentes',
      'Gestión de permisos por perfil profesional: decide quién ve y qué puede hacer en cada pestaña (solo supervisores, coordinadores, admin y RRHH)',
    ],
  },
  {
    version: 'v1.0.17',
    date: '2026-12-07',
    changes: [
      'Botón rojo de Derivación sanitaria dentro de la ficha de cada residente',
      'Validación del PIN de fichaje y registro persistente de cada derivación a urgencias',
      'Informe PDF descargable con datos personales, contactos, alergias, patologías, medicación y tratamientos',
    ],
  },
  {
    version: 'v1.0.16',
    date: '2026-12-07',
    changes: [
      'CRM-Residencias operativo: listado de residentes con búsqueda, alta y edición de fichas',
      'Todas las pestañas permiten introducir datos: contactos, estancias, enseres, documentos, información médica, tratamientos, sujeciones, valoraciones, seguimientos, controles, cuidados, reuniones, actividades e incidencias',
      'Pestañas de áreas profesionales con registros propios por residente',
    ],
  },
  {
    version: 'v1.0.15',
    date: '2026-12-06',
    changes: [
      'Nuevo perfil de acceso CRM-Residencias disponible al crear y editar usuarios',
      'Panel CRM-Residencias con sus pestañas configurables por secciones',
    ],
  },
];

export function isLatestVersion(stored: string | null): boolean {
  if (!stored) return false;
  return stored === APP_VERSION;
}

export function isVersionNewer(candidate: string, current: string): boolean {
  const candidateParts = candidate.replace(/^v/, '').split('.').map(Number);
  const currentParts = current.replace(/^v/, '').split('.').map(Number);
  const length = Math.max(candidateParts.length, currentParts.length);

  for (let index = 0; index < length; index += 1) {
    const candidatePart = candidateParts[index] ?? 0;
    const currentPart = currentParts[index] ?? 0;
    if (candidatePart !== currentPart) return candidatePart > currentPart;
  }

  return false;
}

export function getStoredVersion(): string | null {
  try { return localStorage.getItem('app_version'); } catch { return null; }
}

