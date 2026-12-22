import { supabase } from '../supabaseClient';

export interface ListaItem {
  id: string;
  nombre: string;
  subtitulo?: string;
}

export interface AsignacionesData {
  izquierda: ListaItem[];
  derecha: ListaItem[];
  asignados: Record<string, Set<string>>;
}

type Fila = Record<string, string>;

function agrupar(filas: Fila[], clave: string, valor: string): Record<string, Set<string>> {
  const mapa: Record<string, Set<string>> = {};
  for (const f of filas) (mapa[f[clave]] ??= new Set()).add(f[valor]);
  return mapa;
}

export function actualizarAsignados(
  mapa: Record<string, Set<string>>,
  izquierdaId: string,
  derechaId: string,
  activo: boolean,
): Record<string, Set<string>> {
  const nuevo = new Set(mapa[izquierdaId] ?? []);
  if (activo) nuevo.add(derechaId); else nuevo.delete(derechaId);
  return { ...mapa, [izquierdaId]: nuevo };
}

async function fetchEmpleadosActivos(): Promise<ListaItem[]> {
  const [empRes, puestosRes] = await Promise.all([
    supabase.rpc('get_crm_empleados_asignables'),
    supabase.from('puesto_tags').select('id, nombre'),
  ]);
  if (empRes.error) throw empRes.error;
  if (puestosRes.error) throw puestosRes.error;
  const puestos = new Map(((puestosRes.data ?? []) as { id: string; nombre: string }[]).map((p) => [p.id, p.nombre]));
  const porUsuario = new Map<string, ListaItem>();
  for (const e of (empRes.data ?? []) as { user_id: string; nombre: string; apellidos: string | null; puesto_tag_id: string | null }[]) {
    if (porUsuario.has(e.user_id)) continue;
    porUsuario.set(e.user_id, {
      id: e.user_id,
      nombre: `${e.nombre} ${e.apellidos ?? ''}`.trim(),
      subtitulo: (e.puesto_tag_id && puestos.get(e.puesto_tag_id)) || 'Sin puesto',
    });
  }
  return [...porUsuario.values()];
}

async function fetchPerfilesPorRol(rol: 'supervisor' | 'coordinador'): Promise<ListaItem[]> {
  const { data, error } = await supabase.from('user_profiles').select('id, nombre, email')
    .eq('activo', true).or(`role.eq.${rol},roles.cs.{${rol}}`).order('nombre');
  if (error) throw error;
  return ((data ?? []) as { id: string; nombre: string; email: string | null }[]).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    subtitulo: p.email ?? undefined,
  }));
}

let perfilResidenciasId: string | null = null;

async function fetchPerfilResidenciasId(): Promise<string | null> {
  if (perfilResidenciasId) return perfilResidenciasId;
  const { data, error } = await supabase.from('crm_residencias_perfiles').select('id').eq('codigo', 'crm-residencias').maybeSingle();
  if (error || !data) return null;
  perfilResidenciasId = (data as { id: string }).id;
  return perfilResidenciasId;
}

export async function cargarCentrosPorTrabajador(): Promise<AsignacionesData> {
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData.user?.id;
  if (!userId) throw new Error('Sesión no disponible');

  const [{ data: profile, error: profileError }, empleados, centrosRes, asigRes] = await Promise.all([
    supabase.from('user_profiles').select('role, roles').eq('id', userId).maybeSingle(),
    fetchEmpleadosActivos(),
    supabase.from('centros').select('id, nombre').order('nombre'),
    supabase.from('crm_usuario_centros').select('user_id, centro_id'),
  ]);
  if (profileError) throw profileError;
  if (centrosRes.error) throw centrosRes.error;
  if (asigRes.error) throw asigRes.error;

  const asignaciones = (asigRes.data ?? []) as Fila[];
  const roles = new Set([profile?.role, ...((profile?.roles as string[] | null) ?? [])].filter(Boolean));
  const alcanceGlobal = roles.has('admin') || roles.has('rrhh');
  let empleadosVisibles = empleados;
  let centrosVisibles = (centrosRes.data ?? []) as { id: string; nombre: string }[];
  let asignacionesVisibles = asignaciones;

  if (!alcanceGlobal) {
    const { data: relaciones, error: relacionesError } = await supabase
      .from('coordinador_supervisores')
      .select('supervisor_id')
      .eq('coordinador_id', userId);
    if (relacionesError) throw relacionesError;

    const propietariosPermitidos = new Set<string>([userId, ...((relaciones ?? []) as { supervisor_id: string }[]).map((row) => row.supervisor_id)]);
    const centrosPermitidos = new Set(
      asignaciones.filter((row) => propietariosPermitidos.has(row.user_id)).map((row) => row.centro_id),
    );
    asignacionesVisibles = asignaciones.filter((row) => centrosPermitidos.has(row.centro_id));
    const usuariosVisibles = new Set(asignacionesVisibles.map((row) => row.user_id));
    empleadosVisibles = empleados.filter((empleado) => usuariosVisibles.has(empleado.id));
    centrosVisibles = centrosVisibles.filter((centro) => centrosPermitidos.has(centro.id));
  }

  return {
    izquierda: empleadosVisibles,
    derecha: centrosVisibles.map((c) => ({ id: c.id, nombre: c.nombre })),
    asignados: agrupar(asignacionesVisibles, 'user_id', 'centro_id'),
  };
}

export async function alternarCentroTrabajador(userId: string, centroId: string, activo: boolean): Promise<boolean> {
  // `activo` es el estado ANTES del cambio: true -> quitar, false -> poner.
  const { error } = await supabase.rpc('crm_admin_set_centro_usuario', {
    p_user_id: userId,
    p_centro_id: centroId,
    p_activo: !activo,
  });
  return !error;
}

export async function cargarEmpleadosPorCoordinador(): Promise<AsignacionesData> {
  const [coordinadores, empleados, asigRes] = await Promise.all([
    fetchPerfilesPorRol('coordinador'),
    fetchEmpleadosActivos(),
    supabase.from('crm_coordinador_empleados').select('coordinador_id, empleado_id'),
  ]);
  if (asigRes.error) throw asigRes.error;
  return {
    izquierda: coordinadores,
    derecha: empleados,
    asignados: agrupar((asigRes.data ?? []) as Fila[], 'coordinador_id', 'empleado_id'),
  };
}

export async function alternarEmpleadoCoordinador(coordinadorId: string, empleadoId: string, activo: boolean): Promise<boolean> {
  const { error } = activo
    ? await supabase.from('crm_coordinador_empleados').delete().eq('coordinador_id', coordinadorId).eq('empleado_id', empleadoId)
    : await supabase.from('crm_coordinador_empleados').insert({ coordinador_id: coordinadorId, empleado_id: empleadoId });
  return !error;
}

export async function cargarCoordinadoresPorSupervisor(): Promise<AsignacionesData> {
  const [supervisores, coordinadores, asigRes] = await Promise.all([
    fetchPerfilesPorRol('supervisor'),
    fetchPerfilesPorRol('coordinador'),
    supabase.from('coordinador_supervisores').select('supervisor_id, coordinador_id'),
  ]);
  if (asigRes.error) throw asigRes.error;
  return {
    izquierda: supervisores,
    derecha: coordinadores,
    asignados: agrupar((asigRes.data ?? []) as Fila[], 'supervisor_id', 'coordinador_id'),
  };
}

export async function alternarCoordinadorSupervisor(supervisorId: string, coordinadorId: string, activo: boolean): Promise<boolean> {
  const { error } = activo
    ? await supabase.from('coordinador_supervisores').delete().eq('supervisor_id', supervisorId).eq('coordinador_id', coordinadorId)
    : await supabase.from('coordinador_supervisores').insert({ supervisor_id: supervisorId, coordinador_id: coordinadorId });
  return !error;
}

export async function cargarRolesResidencias(): Promise<AsignacionesData> {
  const perfilId = await fetchPerfilResidenciasId();
  if (!perfilId) throw new Error('Perfil de CRM-Residencias no encontrado');
  const [empleados, rolesRes, asigRes] = await Promise.all([
    fetchEmpleadosActivos(),
    supabase.from('crm_residencias_roles_profesionales').select('id, nombre').eq('perfil_id', perfilId).eq('activo', true).order('nombre'),
    supabase.from('crm_residencias_usuario_roles').select('usuario_id, rol_profesional_id').eq('perfil_id', perfilId).eq('activo', true),
  ]);
  if (rolesRes.error) throw rolesRes.error;
  if (asigRes.error) throw asigRes.error;
  return {
    izquierda: empleados,
    derecha: ((rolesRes.data ?? []) as { id: string; nombre: string }[]).map((r) => ({ id: r.id, nombre: r.nombre })),
    asignados: agrupar((asigRes.data ?? []) as Fila[], 'usuario_id', 'rol_profesional_id'),
  };
}

export async function alternarRolResidencias(usuarioId: string, rolId: string, activo: boolean): Promise<boolean> {
  const perfilId = await fetchPerfilResidenciasId();
  if (!perfilId) return false;
  // `activo` es el estado ANTES del cambio: true -> quitar, false -> poner.
  const { error } = activo
    ? await supabase.from('crm_residencias_usuario_roles').delete()
        .eq('perfil_id', perfilId).eq('usuario_id', usuarioId).eq('rol_profesional_id', rolId)
    : await supabase.from('crm_residencias_usuario_roles')
        .insert({ perfil_id: perfilId, usuario_id: usuarioId, rol_profesional_id: rolId, activo: true });
  return !error;
}
