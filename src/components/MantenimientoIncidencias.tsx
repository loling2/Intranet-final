import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Building2, CheckCircle2, ChevronDown, Clock, KeyRound,
  MessageSquare, RefreshCw, Send, UserRound, Wrench,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';

interface Centro { id: string; nombre: string }

interface MaintenanceIncident {
  id: string;
  numero: string;
  centro_id: string;
  descripcion: string;
  estado: 'pendiente' | 'en_proceso' | 'resuelta';
  creado_por_nombre: string;
  asignado_a_id: string | null;
  asignado_a_nombre: string | null;
  asignado_por_nombre: string | null;
  fecha_resolucion: string | null;
  resuelto_por_nombre: string | null;
  resuelto_con_pin_nombre: string | null;
  created_at: string;
}

interface TecnicoOption {
  id: string;
  nombre: string;
  email: string;
}

interface MaintenancePhoto {
  id: string;
  incidencia_id: string;
  storage_path: string;
  nombre_archivo: string;
}

interface MaintenanceNote {
  id: string;
  incidencia_id: string;
  contenido: string;
  autor_nombre: string;
  created_at: string;
}

interface LegacyIncident {
  id: string;
  titulo: string;
  descripcion: string;
  estado: string;
  prioridad: string;
  fecha: string;
  fecha_resolucion: string | null;
  centro_id: string | null;
  creado_por_nombre: string | null;
  residente_nombre: string;
  centro_nombre: string | null;
}

const MAINTENANCE_STATUS: Record<MaintenanceIncident['estado'], { label: string; bg: string; text: string; dot: string }> = {
  pendiente: { label: 'Pendiente', bg: '#FEF3C7', text: '#92400E', dot: '#F59E0B' },
  en_proceso: { label: 'En proceso', bg: '#DBEAFE', text: '#1D4ED8', dot: '#2563EB' },
  resuelta: { label: 'Resuelta', bg: '#DCFCE7', text: '#166534', dot: '#22C55E' },
};

const LEGACY_STATUS: Record<string, { label: string; bg: string; text: string }> = {
  pendiente: { label: 'Pendiente', bg: '#FEF3C7', text: '#92400E' },
  urgente: { label: 'Urgente', bg: '#FEE2E2', text: '#991B1B' },
  resuelta: { label: 'Resuelta', bg: '#DCFCE7', text: '#166534' },
};

interface MantenimientoIncidenciasProps {
  embedded?: boolean;
  maintenanceOnly?: boolean;
}

export default function MantenimientoIncidencias({ embedded = false, maintenanceOnly = false }: MantenimientoIncidenciasProps) {
  const [view, setView] = useState<'mantenimiento' | 'residentes'>('mantenimiento');
  const [incidencias, setIncidencias] = useState<MaintenanceIncident[]>([]);
  const [legacyIncidencias, setLegacyIncidencias] = useState<LegacyIncident[]>([]);
  const [photos, setPhotos] = useState<MaintenancePhoto[]>([]);
  const [centros, setCentros] = useState<Centro[]>([]);
  const [filterCentro, setFilterCentro] = useState('');
  const [filterEstado, setFilterEstado] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pinIncident, setPinIncident] = useState<MaintenanceIncident | null>(null);
  const [resolutionPin, setResolutionPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notes, setNotes] = useState<MaintenanceNote[]>([]);
  const [noteText, setNoteText] = useState('');
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [tecnicos, setTecnicos] = useState<TecnicoOption[]>([]);

  const { profile } = useAuth();
  const gestorRoles = ['admin', 'rrhh', 'supervisor', 'coordinador'];
  const profileRoles = useMemo(() => {
    const roles = [...(profile?.roles ?? [])];
    if (profile?.role) roles.push(profile.role);
    return roles.filter(Boolean);
  }, [profile]);
  const isGestor = profileRoles.some((role) => gestorRoles.includes(role));
  const isTecnico = profileRoles.includes('mantenimiento') && !isGestor;

  const loadMaintenance = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: incidentError } = await supabase
      .from('mantenimiento_incidencias')
      .select('id, numero, centro_id, descripcion, estado, creado_por_nombre, asignado_a_id, asignado_a_nombre, asignado_por_nombre, fecha_resolucion, resuelto_por_nombre, resuelto_con_pin_nombre, created_at')
      .order('created_at', { ascending: false });
    if (incidentError) {
      console.error('load maintenance incidents failed', incidentError);
      setError('No se pudieron cargar las incidencias de mantenimiento.');
      setIncidencias([]);
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as MaintenanceIncident[];
    setIncidencias(rows);
    if (rows.length > 0) {
      const { data: photoData, error: photoError } = await supabase
        .from('mantenimiento_incidencia_fotos')
        .select('id, incidencia_id, storage_path, nombre_archivo')
        .in('incidencia_id', rows.map((row) => row.id));
      if (photoError) console.error('load maintenance photos failed', photoError);
      setPhotos((photoData ?? []) as MaintenancePhoto[]);
    } else {
      setPhotos([]);
    }
    setLoading(false);
  }, []);

  const loadTecnicos = useCallback(async () => {
    if (!isGestor) {
      setTecnicos([]);
      return;
    }
    const { data, error: tecnicosError } = await supabase.rpc('mantenimiento_tecnicos');
    if (tecnicosError) {
      console.error('load maintenance technicians failed', tecnicosError);
      setTecnicos([]);
      return;
    }
    setTecnicos((data ?? []) as TecnicoOption[]);
  }, [isGestor]);

  useEffect(() => { void loadTecnicos(); }, [loadTecnicos]);

  const loadLegacy = useCallback(async () => {
    const { data, error: legacyError } = await supabase
      .from('crm_incidencias')
      .select('id, titulo, descripcion, estado, prioridad, fecha, fecha_resolucion, centro_id, creado_por_nombre, usuarios_servicios(nombre, apellidos), centros(nombre)')
      .order('fecha', { ascending: false });
    if (legacyError) {
      console.error('load resident incidents in maintenance failed', legacyError);
      setLegacyIncidencias([]);
      return;
    }
    const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => {
      const resident = row.usuarios_servicios as { nombre: string; apellidos: string | null } | null;
      const centro = row.centros as { nombre: string } | null;
      return {
        ...(row as unknown as LegacyIncident),
        residente_nombre: `${resident?.nombre ?? 'Residente'} ${resident?.apellidos ?? ''}`.trim(),
        centro_nombre: centro?.nombre ?? null,
      };
    });
    setLegacyIncidencias(rows);
  }, []);

  const load = useCallback(async () => {
    if (maintenanceOnly) {
      await loadMaintenance();
      return;
    }
    await Promise.all([loadMaintenance(), loadLegacy()]);
  }, [loadLegacy, loadMaintenance, maintenanceOnly]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const interval = window.setInterval(() => { void loadMaintenance(); }, 30000);
    return () => window.clearInterval(interval);
  }, [loadMaintenance]);

  useEffect(() => {
    supabase.from('centros').select('id, nombre').order('nombre')
      .then(({ data, error: centerError }) => {
        if (centerError) console.error('load maintenance centers failed', centerError);
        setCentros((data ?? []) as Centro[]);
      });
  }, []);

  const centerName = (centerId: string | null) => centros.find((center) => center.id === centerId)?.nombre ?? 'Sin centro';

  const changeMaintenanceStatus = async (incident: MaintenanceIncident, estado: MaintenanceIncident['estado'], pin?: string) => {
    if (estado === incident.estado) return;
    setSavingId(incident.id);
    setError('');
    const { error: statusError } = await supabase.rpc('mantenimiento_cambiar_estado', {
      p_incidencia_id: incident.id,
      p_estado: estado,
      p_pin: pin ?? null,
    });
    if (statusError) {
      console.error('update maintenance incident failed', statusError);
      setError(statusError.message.includes('PIN_INVALID') ? 'El PIN no es válido.' : 'No se pudo actualizar la incidencia.');
    } else {
      await loadMaintenance();
    }
    setSavingId(null);
  };

  const requestStatus = (incident: MaintenanceIncident, estado: MaintenanceIncident['estado']) => {
    if (estado === 'resuelta') {
      setPinIncident(incident);
      setResolutionPin('');
      setPinError('');
      return;
    }
    void changeMaintenanceStatus(incident, estado);
  };

  const resolveWithPin = async () => {
    if (!pinIncident) return;
    if (!resolutionPin.trim()) { setPinError('Introduce el PIN para continuar.'); return; }
    setPinError('');
    await changeMaintenanceStatus(pinIncident, 'resuelta', resolutionPin.trim());
    setPinIncident(null);
    setResolutionPin('');
  };

  const toggleNotes = async (incidentId: string) => {
    if (expandedId === incidentId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(incidentId);
    setNoteText('');
    setNotesLoading(true);
    const { data, error: notesError } = await supabase
      .from('mantenimiento_incidencia_notas')
      .select('id, incidencia_id, contenido, autor_nombre, created_at')
      .eq('incidencia_id', incidentId)
      .order('created_at', { ascending: false });
    if (notesError) {
      console.error('load maintenance notes failed', notesError);
      setError('No se pudieron cargar las anotaciones.');
      setNotes([]);
    } else {
      setNotes((data ?? []) as MaintenanceNote[]);
    }
    setNotesLoading(false);
  };

  const addNote = async () => {
    if (!expandedId || !noteText.trim()) return;
    setNoteSaving(true);
    setError('');
    const { error: noteError } = await supabase.rpc('mantenimiento_agregar_anotacion', {
      p_incidencia_id: expandedId,
      p_contenido: noteText.trim(),
    });
    if (noteError) {
      console.error('create maintenance note failed', noteError);
      setError('No se pudo guardar la anotación.');
    } else {
      setNoteText('');
      const { data } = await supabase.from('mantenimiento_incidencia_notas').select('id, incidencia_id, contenido, autor_nombre, created_at').eq('incidencia_id', expandedId).order('created_at', { ascending: false });
      setNotes((data ?? []) as MaintenanceNote[]);
    }
    setNoteSaving(false);
  };

  const asignarIncidencia = async (incident: MaintenanceIncident, tecnicoId: string) => {
    if (!tecnicoId) return;
    setSavingId(incident.id);
    setError('');
    const { error: assignError } = await supabase.rpc('mantenimiento_asignar_incidencia', {
      p_incidencia_id: incident.id,
      p_asignado_a: tecnicoId,
    });
    if (assignError) {
      console.error('assign maintenance incident failed', assignError);
      setError('No se pudo derivar la incidencia. Inténtalo de nuevo.');
    } else {
      await loadMaintenance();
    }
    setSavingId(null);
  };

  const filteredMaintenance = incidencias.filter((incident) => {
    if (filterCentro && incident.centro_id !== filterCentro) return false;
    if (filterEstado && incident.estado !== filterEstado) return false;
    if (search) {
      const query = search.toLowerCase();
      if (!incident.numero.toLowerCase().includes(query) && !incident.descripcion.toLowerCase().includes(query) && !incident.creado_por_nombre.toLowerCase().includes(query)) return false;
    }
    return true;
  });

  const filteredLegacy = legacyIncidencias.filter((incident) => {
    if (filterCentro && incident.centro_id !== filterCentro) return false;
    if (filterEstado && incident.estado !== filterEstado) return false;
    if (search) {
      const query = search.toLowerCase();
      if (!incident.titulo.toLowerCase().includes(query) && !incident.residente_nombre.toLowerCase().includes(query) && !incident.descripcion.toLowerCase().includes(query)) return false;
    }
    return true;
  });

  const maintenanceCounts = {
    pendiente: incidencias.filter((incident) => incident.estado === 'pendiente').length,
    en_proceso: incidencias.filter((incident) => incident.estado === 'en_proceso').length,
    resuelta: incidencias.filter((incident) => incident.estado === 'resuelta').length,
  };

  const renderMaintenanceCard = (incident: MaintenanceIncident) => {
    const status = MAINTENANCE_STATUS[incident.estado];
    const incidentPhotos = photos.filter((photo) => photo.incidencia_id === incident.id);
    const isExpanded = expandedId === incident.id;
    const assignedTecnico = tecnicos.find((tecnico) => tecnico.id === incident.asignado_a_id);
    return (
      <div key={incident.id} className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: status.dot }} />
              <span className="text-xs font-bold tracking-wide" style={{ color: '#C2410C' }}>{incident.numero}</span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: status.bg, color: status.text }}>{status.label}</span>
              {incident.asignado_a_nombre && <span className="text-xs font-semibold px-2 py-0.5 rounded flex items-center gap-1" style={{ backgroundColor: '#FFF7ED', color: '#C2410C' }}><UserRound size={11} /> Derivada a {incident.asignado_a_nombre}</span>}
            </div>
            <p className="text-sm mt-2 whitespace-pre-wrap" style={{ color: '#1E293B', lineHeight: 1.55 }}>{incident.descripcion}</p>
            <div className="flex items-center gap-3 mt-2 flex-wrap text-xs" style={{ color: '#64748B' }}>
              <span className="flex items-center gap-1"><Building2 size={12} /> {centerName(incident.centro_id)}</span>
              <span className="flex items-center gap-1"><Clock size={12} /> {new Date(incident.created_at).toLocaleDateString('es-ES')} {new Date(incident.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
              <span>Registrada por {incident.creado_por_nombre}</span>
            </div>
          </div>
          <div className="relative flex-shrink-0">
            <select value={incident.estado} onChange={(event) => requestStatus(incident, event.target.value as MaintenanceIncident['estado'])} disabled={savingId === incident.id} className="appearance-none pl-3 pr-8 py-2 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-60" style={{ backgroundColor: status.bg, color: status.text, border: `1px solid ${status.dot}55` }}>
              <option value="pendiente">Pendiente</option>
              <option value="en_proceso">En proceso</option>
              <option value="resuelta">Resuelta</option>
            </select>
            <ChevronDown size={13} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: status.text }} />
          </div>
        </div>
        {incidentPhotos.length > 0 && <div className="flex gap-2 mt-3">{incidentPhotos.map((photo) => <a key={photo.id} href={supabase.storage.from('incidencias-fotos').getPublicUrl(photo.storage_path).data.publicUrl} target="_blank" rel="noreferrer" title={photo.nombre_archivo} className="w-14 h-14 rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}><img src={supabase.storage.from('incidencias-fotos').getPublicUrl(photo.storage_path).data.publicUrl} alt={photo.nombre_archivo} className="w-full h-full object-cover" /></a>)}</div>}
        <div className="flex items-center gap-3 mt-3 pt-3" style={{ borderTop: '1px solid #F1F5F9' }}>
          <button onClick={() => void toggleNotes(incident.id)} className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer" style={{ color: '#C2410C' }}><MessageSquare size={13} /> {isExpanded ? 'Ocultar anotaciones' : 'Anotaciones'}</button>
          {isGestor && incident.estado !== 'resuelta' && (
            <div className="flex items-center gap-1.5 ml-auto">
              <UserRound size={13} style={{ color: '#9A3412' }} />
              <select
                value={incident.asignado_a_id ?? ''}
                onChange={(event) => void asignarIncidencia(incident, event.target.value)}
                disabled={savingId === incident.id}
                className="appearance-none px-2 py-1.5 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: '#FFF7ED', color: '#9A3412', border: '1px solid #FED7AA' }}
              >
                <option value="">Derivar a...</option>
                {assignedTecnico && !tecnicos.some((tecnico) => tecnico.id === assignedTecnico.id) && <option value={assignedTecnico.id}>{assignedTecnico.nombre}</option>}
                {tecnicos.map((tecnico) => <option key={tecnico.id} value={tecnico.id}>{tecnico.nombre}</option>)}
              </select>
            </div>
          )}
          {incident.estado === 'resuelta' && incident.resuelto_por_nombre && <span className="text-xs flex items-center gap-1" style={{ color: '#166534' }}><CheckCircle2 size={12} /> Resuelta por {incident.resuelto_por_nombre}{incident.resuelto_con_pin_nombre ? ` · PIN de ${incident.resuelto_con_pin_nombre}` : ''}</span>}
        </div>
        {isExpanded && <div className="mt-3 space-y-3 rounded-lg p-3" style={{ backgroundColor: '#FFF7ED' }}>
          {notesLoading ? <p className="text-xs" style={{ color: '#94A3B8' }}>Cargando anotaciones...</p> : notes.length === 0 ? <p className="text-xs" style={{ color: '#64748B' }}>Todavía no hay anotaciones.</p> : notes.map((note) => <div key={note.id} className="rounded-lg p-2.5" style={{ backgroundColor: '#FFFFFF' }}><p className="text-xs" style={{ color: '#334155', lineHeight: 1.5 }}>{note.contenido}</p><p className="text-[10px] mt-1" style={{ color: '#94A3B8' }}>{note.autor_nombre} · {new Date(note.created_at).toLocaleString('es-ES')}</p></div>)}
          <div className="flex gap-2"><textarea value={noteText} onChange={(event) => setNoteText(event.target.value)} rows={2} placeholder="Añadir una anotación para el seguimiento..." className="flex-1 px-3 py-2 rounded-lg text-xs outline-none resize-none" style={{ backgroundColor: '#FFFFFF', border: '1px solid #FED7AA', color: '#1E293B' }} /><button onClick={() => void addNote()} disabled={noteSaving || !noteText.trim()} className="self-end w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#C2410C', color: '#FFFFFF' }}><Send size={14} /></button></div>
        </div>}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {!embedded && <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Incidencias</h2><p className="text-xs mt-0.5" style={{ color: '#94A3B8' }}>{isTecnico ? 'Las incidencias derivadas a ti aparecerán aquí.' : 'Revisa las incidencias de mantenimiento y derívalas a la persona que las resolverá.'}</p></div>
        <button onClick={() => void load()} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer hover:opacity-90" style={{ backgroundColor: '#FFF7ED', color: '#C2410C', border: '1px solid #FED7AA' }}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar <span className="text-xs font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#FFFFFF', color: '#C2410C' }}>{maintenanceCounts.pendiente}</span></button>
      </div>}

      {!maintenanceOnly && <div className="flex gap-1 p-1 rounded-xl w-fit" style={{ backgroundColor: '#FFEDD5' }}>
        <button onClick={() => { setView('mantenimiento'); setFilterEstado(''); }} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: view === 'mantenimiento' ? '#FFFFFF' : 'transparent', color: view === 'mantenimiento' ? '#C2410C' : '#9A3412' }}><Wrench size={13} /> Mantenimiento</button>
        <button onClick={() => { setView('residentes'); setFilterEstado(''); }} className="px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: view === 'residentes' ? '#FFFFFF' : 'transparent', color: view === 'residentes' ? '#0369A1' : '#9A3412' }}>Incidencias de residentes</button>
      </div>}

      {view === 'mantenimiento' && <div className="grid grid-cols-3 gap-3">{(['pendiente', 'en_proceso', 'resuelta'] as const).map((key) => <div key={key} className="rounded-xl p-4" style={{ backgroundColor: MAINTENANCE_STATUS[key].bg, border: `1px solid ${MAINTENANCE_STATUS[key].dot}44` }}><p className="text-xs font-semibold uppercase tracking-wider" style={{ color: MAINTENANCE_STATUS[key].text }}>{MAINTENANCE_STATUS[key].label}</p><p className="text-2xl font-bold mt-1" style={{ color: MAINTENANCE_STATUS[key].text }}>{maintenanceCounts[key]}</p></div>)}</div>}

      <div className="flex flex-wrap gap-3"><div className="flex-1 min-w-[200px]"><input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={view === 'mantenimiento' ? 'Buscar por número, descripción o persona...' : 'Buscar por título, residente o descripción...'} className="w-full px-3 py-2.5 rounded-xl text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }} /></div><select value={filterCentro} onChange={(event) => setFilterCentro(event.target.value)} className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}><option value="">Todos los centros</option>{centros.map((center) => <option key={center.id} value={center.id}>{center.nombre}</option>)}</select><select value={filterEstado} onChange={(event) => setFilterEstado(event.target.value)} className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}><option value="">Todos los estados</option>{view === 'mantenimiento' ? <><option value="pendiente">Pendiente</option><option value="en_proceso">En proceso</option><option value="resuelta">Resuelta</option></> : <><option value="pendiente">Pendiente</option><option value="urgente">Urgente</option><option value="resuelta">Resuelta</option></>}</select></div>

      {error && <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}><AlertTriangle size={14} style={{ color: '#DC2626' }} /><p className="text-xs" style={{ color: '#DC2626' }}>{error}</p></div>}

      {loading ? <div className="flex items-center justify-center py-16"><RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} /></div> : view === 'mantenimiento' ? (filteredMaintenance.length === 0 ? <EmptyState icon={<Wrench size={32} />} text={isTecnico ? 'No hay incidencias derivadas a ti todavía' : 'No hay incidencias de mantenimiento'} /> : <div className="space-y-3">{filteredMaintenance.map(renderMaintenanceCard)}</div>) : (filteredLegacy.length === 0 ? <EmptyState icon={<AlertTriangle size={32} />} text="No hay incidencias de residentes" /> : <div className="space-y-3">{filteredLegacy.map((incident) => { const status = LEGACY_STATUS[incident.estado] ?? LEGACY_STATUS.pendiente; return <div key={incident.id} className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-start justify-between gap-3"><div><span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: status.bg, color: status.text }}>{status.label}</span><p className="text-sm font-semibold mt-2" style={{ color: '#1E293B' }}>{incident.titulo}</p><p className="text-xs mt-1" style={{ color: '#64748B' }}>{incident.residente_nombre} · {incident.centro_nombre ?? 'Sin centro'}</p><p className="text-xs mt-2" style={{ color: '#475569' }}>{incident.descripcion}</p></div><span className="text-xs" style={{ color: '#94A3B8' }}>{new Date(incident.fecha).toLocaleDateString('es-ES')}</span></div></div>; })}</div>)}

      {pinIncident && <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-start gap-3 mb-5"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}><KeyRound size={18} style={{ color: '#047857' }} /></div><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar resolución</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>La resolución quedará registrada con el titular del PIN.</p></div></div><input autoFocus type="password" inputMode="numeric" maxLength={12} value={resolutionPin} onChange={(event) => setResolutionPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void resolveWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />{pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={() => setPinIncident(null)} className="px-4 py-2 rounded-lg text-sm cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => void resolveWithPin()} disabled={savingId === pinIncident.id} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}>{savingId === pinIncident.id ? 'Guardando...' : 'Confirmar'}</button></div></div></div>}
    </div>
  );
}

function EmptyState({ icon, text }: { icon: ReactNode; text: string }) {
  return <div className="flex flex-col items-center py-16 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', color: '#E2E8F0' }}>{icon}<p className="text-sm mt-3" style={{ color: '#94A3B8' }}>{text}</p></div>;
}
