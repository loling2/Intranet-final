import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Clock, KeyRound, Save, Search } from 'lucide-react';
import { supabase } from '../supabaseClient';
import CrmAsignacionPanel from './CrmAsignacionPanel';
import { alternarCentroTrabajador, alternarRolResidencias, cargarCentrosPorTrabajador, cargarRolesResidencias } from '../lib/crmAsignaciones';

interface ProfessionalRole {
  id: string;
  codigo: string;
  nombre: string;
}

interface Pestana {
  id: string;
  clave: string;
  nombre: string;
  seccion: string;
  orden: number;
}

type Action = 'puede_ver' | 'puede_crear' | 'puede_editar' | 'puede_borrar';

type Permission = Record<Action, boolean>;

interface PermissionRow extends Permission {
  rol_profesional_id: string;
  pestana_id: string;
}

const ACTIONS: { key: Action; label: string }[] = [
  { key: 'puede_ver', label: 'Ver' },
  { key: 'puede_crear', label: 'Crear' },
  { key: 'puede_editar', label: 'Editar' },
  { key: 'puede_borrar', label: 'Borrar' },
];

const SECTION_LABELS: Record<string, string> = {
  general: 'Expediente General',
  medico: 'Área Médica',
  enfermeria: 'Enfermería y Cuidados',
  profesionales: 'Áreas Profesionales',
  interdisciplinar: 'Trabajo Interdisciplinar',
};

export default function CrmResidenciasPermisosModule() {
  const [roles, setRoles] = useState<ProfessionalRole[]>([]);
  const [pestanas, setPestanas] = useState<Pestana[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: profile, error: profileError } = await supabase.from('crm_residencias_perfiles').select('id').eq('codigo', 'crm-residencias').maybeSingle();
    if (profileError || !profile) {
      setError('No se pudo cargar la configuración del perfil.');
      setLoading(false);
      return;
    }
    const [{ data: rolesData, error: rolesError }, { data: tabsData, error: tabsError }, { data: permissionsData, error: permissionsError }] = await Promise.all([
      supabase.from('crm_residencias_roles_profesionales').select('id, codigo, nombre').eq('perfil_id', profile.id).eq('activo', true).order('nombre'),
      supabase.from('crm_residencias_pestanas').select('id, clave, nombre, seccion, orden').eq('perfil_id', profile.id).eq('activo', true).order('orden'),
      supabase.from('crm_residencias_permisos').select('rol_profesional_id, pestana_id, puede_ver, puede_crear, puede_editar, puede_borrar').eq('perfil_id', profile.id),
    ]);
    if (rolesError || tabsError || permissionsError) {
      setError('No se pudieron cargar los permisos.');
    } else {
      const nextRoles = (rolesData ?? []) as ProfessionalRole[];
      setRoles(nextRoles);
      setPestanas((tabsData ?? []) as Pestana[]);
      setPermissions((permissionsData ?? []) as PermissionRow[]);
      setSelectedRoleId((previous) => previous ?? nextRoles[0]?.id ?? null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const selectedRole = roles.find((role) => role.id === selectedRoleId) ?? null;
  const visibleTabs = useMemo(() => {
    const query = search.trim().toLowerCase();
    return pestanas.filter((tab) => !query || `${tab.nombre} ${tab.seccion}`.toLowerCase().includes(query));
  }, [pestanas, search]);

  const getPermission = (tabId: string): Permission => {
    const row = permissions.find((item) => item.rol_profesional_id === selectedRoleId && item.pestana_id === tabId);
    return row ?? { puede_ver: false, puede_crear: false, puede_editar: false, puede_borrar: false };
  };

  const toggle = async (tab: Pestana, action: Action) => {
    if (!selectedRole) return;
    const current = getPermission(tab.id);
    const next = !current[action];
    const key = `${tab.id}:${action}`;
    setSaving(key);
    setError('');
    const { data: profile } = await supabase.from('crm_residencias_perfiles').select('id').eq('codigo', 'crm-residencias').maybeSingle();
    if (!profile) {
      setError('No se pudo guardar el permiso.');
      setSaving(null);
      return;
    }
    const { error: saveError } = await supabase.from('crm_residencias_permisos').upsert({
      perfil_id: profile.id,
      rol_profesional_id: selectedRole.id,
      pestana_id: tab.id,
      puede_ver: action === 'puede_ver' ? next : current.puede_ver,
      puede_crear: action === 'puede_crear' ? next : current.puede_crear,
      puede_editar: action === 'puede_editar' ? next : current.puede_editar,
      puede_borrar: action === 'puede_borrar' ? next : current.puede_borrar,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'rol_profesional_id,pestana_id' });
    if (saveError) {
      console.error('CRM-Residencias permission save failed', saveError);
      setError('No se pudo guardar el permiso.');
    } else {
      setPermissions((previous) => {
        const existing = previous.find((item) => item.rol_profesional_id === selectedRole.id && item.pestana_id === tab.id);
        if (existing) return previous.map((item) => item === existing ? { ...item, [action]: next } : item);
        return [...previous, { rol_profesional_id: selectedRole.id, pestana_id: tab.id, puede_ver: action === 'puede_ver' ? next : false, puede_crear: action === 'puede_crear' ? next : false, puede_editar: action === 'puede_editar' ? next : false, puede_borrar: action === 'puede_borrar' ? next : false }];
      });
    }
    setSaving(null);
  };

  if (loading) return <div className="py-12 text-center"><Clock size={23} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando permisos...</p></div>;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}><KeyRound size={19} style={{ color: '#047857' }} /></div><div><h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Permisos de CRM-Residencias</h2><p className="text-sm mt-1" style={{ color: '#64748B' }}>Selecciona un perfil profesional y decide qué pestañas puede ver y qué acciones puede realizar.</p></div></div>
      {error && <p className="text-xs" style={{ color: '#B91C1C' }}>{error}</p>}
      <div className="rounded-xl p-5" style={{ backgroundColor: '#F0FDFA', border: '1px solid #99F6E4' }}>
        <h3 className="text-base font-bold" style={{ color: '#134E4A' }}>Visibilidad de residentes por centro</h3>
        <p className="text-sm mt-1 mb-4" style={{ color: '#0F766E' }}>Asigna a cada empleado los centros cuyos residentes podrá consultar en CRM-Residencias. Esta asignación es la misma que se utiliza en CRM.</p>
        <CrmAsignacionPanel
          titulo="Asignación de centros"
          descripcion="Activa los centros cuyos residentes podrá consultar cada empleado."
          tituloIzquierda="Empleados"
          tituloDerecha="Centros"
          textoVacioIzquierda="No hay empleados que coincidan"
          unidad={{ singular: 'centro', plural: 'centros' }}
          cargar={cargarCentrosPorTrabajador}
          alternar={alternarCentroTrabajador}
        />
      </div>
      <div className="rounded-xl p-5" style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}>
        <h3 className="text-base font-bold" style={{ color: '#14532D' }}>Roles profesionales por empleado</h3>
        <p className="text-sm mt-1 mb-4" style={{ color: '#166534' }}>Cada empleado recibe automáticamente el rol de su puesto de trabajo (fisioterapeuta, logopeda, gerocultor...). Aquí puedes ajustarlo a mano si alguien necesita un rol distinto. Para ver residentes, el empleado necesita un rol profesional y un centro asignado.</p>
        <CrmAsignacionPanel
          titulo="Asignación de roles profesionales"
          descripcion="Activa los roles profesionales que tendrá cada empleado en CRM-Residencias."
          tituloIzquierda="Empleados"
          tituloDerecha="Roles profesionales"
          textoVacioIzquierda="No hay empleados que coincidan"
          unidad={{ singular: 'rol', plural: 'roles' }}
          cargar={cargarRolesResidencias}
          alternar={alternarRolResidencias}
        />
      </div>
      <div className="flex flex-wrap gap-2">{roles.map((role) => <button type="button" key={role.id} onClick={() => setSelectedRoleId(role.id)} className="px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: selectedRoleId === role.id ? '#047857' : '#FFFFFF', color: selectedRoleId === role.id ? '#FFFFFF' : '#475569', border: `1px solid ${selectedRoleId === role.id ? '#047857' : '#E2E8F0'}` }}>{role.nombre}</button>)}</div>
      <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Search size={15} style={{ color: '#94A3B8' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar pestaña..." className="flex-1 bg-transparent outline-none text-sm" style={{ color: '#0F172A' }} /></div>
      <div className="space-y-5">{Object.entries(SECTION_LABELS).map(([section, label]) => { const tabs = visibleTabs.filter((tab) => tab.seccion === section); if (tabs.length === 0) return null; return <section key={section}><h3 className="text-xs font-bold uppercase tracking-wide mb-2" style={{ color: '#64748B' }}>{label}</h3><div className="rounded-xl overflow-hidden" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>{tabs.map((tab) => { const permission = getPermission(tab.id); return <div key={tab.id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between" style={{ borderBottom: '1px solid #F1F5F9' }}><span className="text-sm font-medium" style={{ color: '#0F172A' }}>{tab.nombre}</span><div className="flex flex-wrap gap-2">{ACTIONS.map((action) => { const active = permission[action.key]; const saveKey = `${tab.id}:${action.key}`; return <button type="button" key={action.key} onClick={() => toggle(tab, action.key)} disabled={saving === saveKey} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: active ? '#ECFDF5' : '#F8FAFC', color: active ? '#047857' : '#94A3B8', border: `1px solid ${active ? '#A7F3D0' : '#E2E8F0'}` }}>{active ? <Check size={12} /> : <span className="w-3" />}{action.label}{saving === saveKey && <Save size={11} className="animate-pulse" />}</button>; })}</div></div>; })}</div></section>; })}</div>
    </div>
  );
}
