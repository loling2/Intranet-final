import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Building2, Camera, CheckCircle2, Clock, ImagePlus, KeyRound,
  RefreshCw, Send, UserRound, Wrench, X,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';

interface Centro { id: string; nombre: string }

interface MaintenancePartActivity {
  fecha?: string;
  ubicacion?: string;
  horas?: string;
  importeMaterial?: string;
  lugarCompra?: string;
  tipoActividad?: string;
  descripcion?: string;
  observaciones?: string;
}

interface MaintenancePartData {
  trabajador?: string;
  observacionesGenerales?: string;
  actividades?: MaintenancePartActivity[];
}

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
  resolucion: string | null;
  resuelto_por_nombre: string | null;
  resuelto_con_pin_nombre: string | null;
  parte_datos: MaintenancePartData | null;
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

interface MaintenanceHistoryEntry {
  id: string;
  incidencia_id: string;
  tipo: string;
  estado_anterior: string | null;
  estado_nuevo: string | null;
  descripcion: string | null;
  actor_nombre: string;
  pin_nombre: string | null;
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
  pendiente: { label: 'Pendientes', bg: '#FEF3C7', text: '#92400E', dot: '#F59E0B' },
  en_proceso: { label: 'En proceso', bg: '#DBEAFE', text: '#1D4ED8', dot: '#2563EB' },
  resuelta: { label: 'Finalizada', bg: '#DCFCE7', text: '#166534', dot: '#22C55E' },
};

const LEGACY_STATUS: Record<string, { label: string; bg: string; text: string }> = {
  pendiente: { label: 'Pendiente', bg: '#FEF3C7', text: '#92400E' },
  urgente: { label: 'Urgente', bg: '#FEE2E2', text: '#991B1B' },
  resuelta: { label: 'Resuelta', bg: '#DCFCE7', text: '#166534' },
};

const HISTORY_TYPE_LABEL: Record<string, { label: string; color: string }> = {
  creacion: { label: 'Creada', color: '#0369A1' },
  estado: { label: 'Estado', color: '#1D4ED8' },
  asignacion: { label: 'Derivación', color: '#C2410C' },
  anotacion: { label: 'Anotación', color: '#64748B' },
  foto: { label: 'Foto', color: '#7C2D12' },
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
  const [resolutionText, setResolutionText] = useState('');
  const [resolutionPin, setResolutionPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [tecnicos, setTecnicos] = useState<TecnicoOption[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailNotes, setDetailNotes] = useState<MaintenanceNote[]>([]);
  const [detailHistory, setDetailHistory] = useState<MaintenanceHistoryEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [newPhotos, setNewPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoDragActive, setPhotoDragActive] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const { profile } = useAuth();
  const profileRoles = useMemo(() => {
    const roles = [...(profile?.roles ?? [])];
    if (profile?.role) roles.push(profile.role);
    return roles.filter(Boolean);
  }, [profile]);
  // Solo admin/rrhh o el perfil doble mantenimiento+supervisor pueden derivar.
  const isDerivador = profileRoles.some((role) => ['admin', 'rrhh'].includes(role))
    || (profileRoles.includes('mantenimiento') && profileRoles.includes('supervisor'));
  const isGestor = profileRoles.some((role) => ['admin', 'rrhh', 'supervisor', 'coordinador'].includes(role));
  const isTecnico = profileRoles.includes('mantenimiento') && !isGestor;

  const loadMaintenance = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: incidentError } = await supabase
      .from('mantenimiento_incidencias')
      .select('id, numero, centro_id, descripcion, estado, creado_por_nombre, asignado_a_id, asignado_a_nombre, asignado_por_nombre, fecha_resolucion, resolucion, resuelto_por_nombre, resuelto_con_pin_nombre, parte_datos, created_at')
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
    if (!isDerivador) {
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
  }, [isDerivador]);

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

  const changeMaintenanceStatus = async (incident: MaintenanceIncident, estado: MaintenanceIncident['estado'], pin?: string, resolucion?: string) => {
    if (estado === incident.estado) return;
    setSavingId(incident.id);
    setError('');
    const { error: statusError } = await supabase.rpc('mantenimiento_cambiar_estado', {
      p_incidencia_id: incident.id,
      p_estado: estado,
      p_pin: pin ?? null,
      p_resolucion: resolucion ?? null,
    });
    if (statusError) {
      console.error('update maintenance incident failed', statusError);
      setError(statusError.message.includes('PIN_INVALID') ? 'El PIN no es válido.' : 'No se pudo actualizar la incidencia.');
    } else {
      await loadMaintenance();
    }
    setSavingId(null);
  };

  const openDetail = async (incidentId: string) => {
    setDetailId(incidentId);
    setDetailNotes([]);
    setDetailHistory([]);
    setNoteText('');
    setNewPhotos([]);
    setDetailLoading(true);
    const [notesResult, historyResult] = await Promise.all([
      supabase.from('mantenimiento_incidencia_notas').select('id, incidencia_id, contenido, autor_nombre, created_at').eq('incidencia_id', incidentId).order('created_at', { ascending: false }),
      supabase.from('mantenimiento_incidencia_historial').select('id, incidencia_id, tipo, estado_anterior, estado_nuevo, descripcion, actor_nombre, pin_nombre, created_at').eq('incidencia_id', incidentId).order('created_at', { ascending: false }),
    ]);
    if (notesResult.error) console.error('load maintenance notes failed', notesResult.error);
    if (historyResult.error) console.error('load maintenance history failed', historyResult.error);
    setDetailNotes((notesResult.data ?? []) as MaintenanceNote[]);
    setDetailHistory((historyResult.data ?? []) as MaintenanceHistoryEntry[]);
    setDetailLoading(false);
  };

  const closeDetail = () => {
    setDetailId(null);
    setNewPhotos([]);
  };

  const addNote = async () => {
    if (!detailId || !noteText.trim()) return;
    setNoteSaving(true);
    setError('');
    const { error: noteError } = await supabase.rpc('mantenimiento_agregar_anotacion', {
      p_incidencia_id: detailId,
      p_contenido: noteText.trim(),
    });
    if (noteError) {
      console.error('create maintenance note failed', noteError);
      setError('No se pudo guardar la anotación.');
    } else {
      setNoteText('');
      const { data } = await supabase.from('mantenimiento_incidencia_notas').select('id, incidencia_id, contenido, autor_nombre, created_at').eq('incidencia_id', detailId).order('created_at', { ascending: false });
      setDetailNotes((data ?? []) as MaintenanceNote[]);
      const { data: historyData } = await supabase.from('mantenimiento_incidencia_historial').select('id, incidencia_id, tipo, estado_anterior, estado_nuevo, descripcion, actor_nombre, pin_nombre, created_at').eq('incidencia_id', detailId).order('created_at', { ascending: false });
      setDetailHistory((historyData ?? []) as MaintenanceHistoryEntry[]);
    }
    setNoteSaving(false);
  };

  const uploadDetailPhotos = async (photoBatch: { file: File; preview: string }[]) => {
    if (!detailId || photoBatch.length === 0) return;
    setPhotoUploading(true);
    setError('');
    try {
      for (const photo of photoBatch) {
        const safeName = photo.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `mantenimiento/${detailId}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from('incidencias-fotos').upload(path, photo.file, {
          upsert: false,
          contentType: photo.file.type,
        });
        if (uploadError) throw uploadError;
        const { error: photoError } = await supabase.rpc('mantenimiento_registrar_foto', {
          p_incidencia_id: detailId,
          p_storage_path: path,
          p_nombre_archivo: photo.file.name,
        });
        if (photoError) throw photoError;
      }
      setNewPhotos((previous) => previous.filter((photo) => !photoBatch.includes(photo)));
      photoBatch.forEach((photo) => URL.revokeObjectURL(photo.preview));
      await loadMaintenance();
    } catch (uploadCause) {
      console.error('maintenance photo upload failed', uploadCause);
      setError('No se pudieron subir las fotos. Inténtalo de nuevo.');
    } finally {
      setPhotoUploading(false);
    }
  };

  const addDetailPhotos = (files: File[]) => {
    const remaining = Math.max(0, 5 - newPhotos.length);
    const prepared = files
      .filter((file) => file.type.startsWith('image/') && file.size <= 10 * 1024 * 1024)
      .slice(0, remaining)
      .map((file) => ({ file, preview: URL.createObjectURL(file) }));
    if (prepared.length === 0) return;
    setNewPhotos((previous) => [...previous, ...prepared]);
    void uploadDetailPhotos(prepared);
  };

  const removeDetailPhoto = (index: number) => {
    setNewPhotos((previous) => {
      const photo = previous[index];
      if (photo) URL.revokeObjectURL(photo.preview);
      return previous.filter((_, photoIndex) => photoIndex !== index);
    });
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

  const resolveWithPin = async () => {
    if (!pinIncident) return;
    if (!resolutionPin.trim()) { setPinError('Introduce el PIN para continuar.'); return; }
    if (!resolutionText.trim()) { setPinError('Explica qué ha pasado y cómo se ha resuelto.'); return; }
    setPinError('');
    const target = pinIncident;
    const pin = resolutionPin.trim();
    const text = resolutionText.trim();
    setPinIncident(null);
    setResolutionPin('');
    setResolutionText('');
    await changeMaintenanceStatus(target, 'resuelta', pin, text);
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

  const detailIncident = incidencias.find((incident) => incident.id === detailId) ?? null;
  const detailPhotos = photos.filter((photo) => photo.incidencia_id === detailId);
  const detailPart = detailIncident?.parte_datos;

  const renderMaintenanceCard = (incident: MaintenanceIncident) => {
    const status = MAINTENANCE_STATUS[incident.estado];
    const incidentPhotos = photos.filter((photo) => photo.incidencia_id === incident.id);
    return (
      <button
        key={incident.id}
        onClick={() => void openDetail(incident.id)}
        disabled={savingId === incident.id}
        className="w-full text-left rounded-xl p-4 cursor-pointer transition-shadow hover:shadow-md disabled:opacity-60"
        style={{ backgroundColor: '#FFFFFF', border: `1px solid ${status.dot}55` }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold tracking-wide" style={{ color: '#C2410C' }}>{incident.numero}</span>
          {incident.asignado_a_nombre && <span className="text-xs font-semibold px-2 py-0.5 rounded flex items-center gap-1" style={{ backgroundColor: '#FFF7ED', color: '#C2410C' }}><UserRound size={11} /> {incident.asignado_a_nombre}</span>}
        </div>
        <p className="text-sm mt-2 whitespace-pre-wrap line-clamp-3" style={{ color: '#1E293B', lineHeight: 1.55 }}>{incident.descripcion}</p>
        {incidentPhotos.length > 0 && <div className="flex items-center gap-1 mt-2 text-xs" style={{ color: '#94A3B8' }}><ImagePlus size={12} /> {incidentPhotos.length} {incidentPhotos.length === 1 ? 'foto' : 'fotos'}</div>}
        <div className="flex items-center gap-3 mt-2 flex-wrap text-xs" style={{ color: '#64748B' }}>
          <span className="flex items-center gap-1"><Building2 size={12} /> {centerName(incident.centro_id)}</span>
          <span className="flex items-center gap-1"><Clock size={12} /> {new Date(incident.created_at).toLocaleDateString('es-ES')} {new Date(incident.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        {incident.estado === 'resuelta' && incident.resuelto_por_nombre && <p className="text-xs mt-2 flex items-center gap-1" style={{ color: '#166534' }}><CheckCircle2 size={12} /> {incident.resuelto_por_nombre}{incident.resuelto_con_pin_nombre ? ` · PIN de ${incident.resuelto_con_pin_nombre}` : ''}</p>}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {!embedded && <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Incidencias</h2><p className="text-xs mt-0.5" style={{ color: '#94A3B8' }}>{isTecnico ? 'Las incidencias derivadas a ti aparecerán aquí.' : 'Haz clic en una tarjeta para ver su detalle, fotos y trazabilidad.'}</p></div>
        <button onClick={() => void load()} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer hover:opacity-90" style={{ backgroundColor: '#FFF7ED', color: '#C2410C', border: '1px solid #FED7AA' }}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar</button>
      </div>}

      {!maintenanceOnly && <div className="flex gap-1 p-1 rounded-xl w-fit" style={{ backgroundColor: '#FFEDD5' }}>
        <button onClick={() => { setView('mantenimiento'); setFilterEstado(''); }} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: view === 'mantenimiento' ? '#FFFFFF' : 'transparent', color: view === 'mantenimiento' ? '#C2410C' : '#9A3412' }}><Wrench size={13} /> Mantenimiento</button>
        <button onClick={() => { setView('residentes'); setFilterEstado(''); }} className="px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: view === 'residentes' ? '#FFFFFF' : 'transparent', color: view === 'residentes' ? '#0369A1' : '#9A3412' }}>Incidencias de residentes</button>
      </div>}

      <div className="flex flex-wrap gap-3"><div className="flex-1 min-w-[200px]"><input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={view === 'mantenimiento' ? 'Buscar por número, descripción o persona...' : 'Buscar por título, residente o descripción...'} className="w-full px-3 py-2.5 rounded-xl text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }} /></div><select value={filterCentro} onChange={(event) => setFilterCentro(event.target.value)} className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}><option value="">Todos los centros</option>{centros.map((center) => <option key={center.id} value={center.id}>{center.nombre}</option>)}</select><select value={filterEstado} onChange={(event) => setFilterEstado(event.target.value)} className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}><option value="">Todos los estados</option>{view === 'mantenimiento' ? <><option value="pendiente">Pendientes</option><option value="en_proceso">En proceso</option><option value="resuelta">Finalizada</option></> : <><option value="pendiente">Pendiente</option><option value="urgente">Urgente</option><option value="resuelta">Resuelta</option></>}</select></div>

      {error && <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}><AlertTriangle size={14} style={{ color: '#DC2626' }} /><p className="text-xs" style={{ color: '#DC2626' }}>{error}</p></div>}

      {loading ? <div className="flex items-center justify-center py-16"><RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} /></div> : view === 'mantenimiento' ? (filteredMaintenance.length === 0 ? <EmptyState icon={<Wrench size={32} />} text={isTecnico ? 'No hay incidencias derivadas a ti todavía' : 'No hay incidencias de mantenimiento'} /> : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
          {(['pendiente', 'en_proceso', 'resuelta'] as const).map((column) => {
            const columnStatus = MAINTENANCE_STATUS[column];
            const columnIncidents = filteredMaintenance.filter((incident) => incident.estado === column);
            return (
              <div key={column} className="rounded-xl p-3 space-y-3" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wider flex items-center gap-2" style={{ color: columnStatus.text }}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: columnStatus.dot }} /> {columnStatus.label}
                  </span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: columnStatus.bg, color: columnStatus.text }}>{columnIncidents.length}</span>
                </div>
                {columnIncidents.map(renderMaintenanceCard)}
                {columnIncidents.length === 0 && <p className="text-xs text-center py-6" style={{ color: '#94A3B8' }}>Sin incidencias</p>}
              </div>
            );
          })}
        </div>
      )) : (filteredLegacy.length === 0 ? <EmptyState icon={<AlertTriangle size={32} />} text="No hay incidencias de residentes" /> : <div className="space-y-3">{filteredLegacy.map((incident) => { const status = LEGACY_STATUS[incident.estado] ?? LEGACY_STATUS.pendiente; return <div key={incident.id} className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-start justify-between gap-3"><div><span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: status.bg, color: status.text }}>{status.label}</span><p className="text-sm font-semibold mt-2" style={{ color: '#1E293B' }}>{incident.titulo}</p><p className="text-xs mt-1" style={{ color: '#64748B' }}>{incident.residente_nombre} · {incident.centro_nombre ?? 'Sin centro'}</p><p className="text-xs mt-2" style={{ color: '#475569' }}>{incident.descripcion}</p></div><span className="text-xs" style={{ color: '#94A3B8' }}>{new Date(incident.fecha).toLocaleDateString('es-ES')}</span></div></div>; })}</div>)}

      {detailIncident && <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }} onClick={closeDetail}>
        <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }} onClick={(event) => event.stopPropagation()}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold tracking-wide" style={{ color: '#C2410C' }}>{detailIncident.numero}</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: MAINTENANCE_STATUS[detailIncident.estado].bg, color: MAINTENANCE_STATUS[detailIncident.estado].text }}>{MAINTENANCE_STATUS[detailIncident.estado].label}</span>
              </div>
              <h3 className="text-sm font-semibold mt-2 whitespace-pre-wrap" style={{ color: '#0F172A', lineHeight: 1.55 }}>{detailIncident.descripcion}</h3>
              <p className="text-xs mt-1.5" style={{ color: '#64748B' }}>{centerName(detailIncident.centro_id)} · {new Date(detailIncident.created_at).toLocaleDateString('es-ES')} {new Date(detailIncident.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} · Registrada por {detailIncident.creado_por_nombre}</p>
            </div>
            <button onClick={closeDetail} className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}><X size={15} /></button>
          </div>

          {detailPart?.trabajador && <div className="mt-4 rounded-xl p-3" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748B' }}>Datos del parte</h4>
            <p className="text-xs mt-2" style={{ color: '#334155' }}><span className="font-semibold">Trabajador:</span> {detailPart.trabajador}</p>
            {detailPart.actividades?.map((activity, index) => <div key={index} className="mt-2 pt-2" style={{ borderTop: '1px solid #E2E8F0' }}><p className="text-xs font-semibold" style={{ color: '#475569' }}>{activity.fecha ? new Date(`${activity.fecha}T00:00:00`).toLocaleDateString('es-ES') : `Actividad ${index + 1}`}{activity.tipoActividad ? ` · ${activity.tipoActividad}` : ''}{activity.ubicacion ? ` · ${activity.ubicacion}` : ''}</p><p className="text-xs mt-1 whitespace-pre-wrap" style={{ color: '#475569' }}>{activity.descripcion}</p><p className="text-[10px] mt-1" style={{ color: '#94A3B8' }}>{activity.horas ? `${activity.horas} h` : ''}{activity.importeMaterial ? ` · Material: ${activity.importeMaterial}` : ''}{activity.lugarCompra ? ` · Compra: ${activity.lugarCompra}` : ''}</p></div>)}
            {detailPart.observacionesGenerales && <p className="text-xs mt-2 whitespace-pre-wrap" style={{ color: '#475569' }}><span className="font-semibold">Observaciones:</span> {detailPart.observacionesGenerales}</p>}
          </div>}

          {detailPhotos.length > 0 && <div className="flex gap-2 mt-4 flex-wrap">{detailPhotos.map((photo) => <a key={photo.id} href={supabase.storage.from('incidencias-fotos').getPublicUrl(photo.storage_path).data.publicUrl} target="_blank" rel="noreferrer" title={photo.nombre_archivo} className="w-16 h-16 rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}><img src={supabase.storage.from('incidencias-fotos').getPublicUrl(photo.storage_path).data.publicUrl} alt={photo.nombre_archivo} className="w-full h-full object-cover" /></a>)}</div>}

          {isDerivador && detailIncident.estado !== 'resuelta' && (
            <div className="mt-4 rounded-xl p-3" style={{ backgroundColor: '#FFF7ED', border: '1px solid #FED7AA' }}>
              <div className="flex items-center gap-2">
                <UserRound size={14} style={{ color: '#9A3412' }} />
                <span className="text-xs font-semibold" style={{ color: '#9A3412' }}>Derivar a...</span>
                {detailIncident.asignado_a_nombre && <span className="text-xs" style={{ color: '#C2410C' }}>Actualmente: {detailIncident.asignado_a_nombre}</span>}
                <select
                  value=""
                  onChange={(event) => void asignarIncidencia(detailIncident, event.target.value)}
                  disabled={savingId === detailIncident.id}
                  className="appearance-none ml-auto px-2 py-1.5 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: '#FFFFFF', color: '#9A3412', border: '1px solid #FED7AA' }}
                >
                  <option value="">Elegir persona</option>
                  {tecnicos.map((tecnico) => <option key={tecnico.id} value={tecnico.id}>{tecnico.nombre}</option>)}
                </select>
              </div>
            </div>
          )}

          <div className="flex gap-1 p-1 rounded-xl w-fit mt-5" style={{ backgroundColor: '#F1F5F9' }}>
            <button onClick={() => { setDetailId(detailIncident.id); }} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#0F172A', boxShadow: '0 1px 2px rgba(15,23,42,0.08)' }}>Trazabilidad</button>
          </div>

          <div className="mt-4">
            <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748B' }}>Trazabilidad (fecha y hora)</h4>
            {detailLoading ? <p className="text-xs mt-2" style={{ color: '#94A3B8' }}>Cargando...</p> : detailHistory.length === 0 ? <p className="text-xs mt-2" style={{ color: '#94A3B8' }}>Sin movimientos registrados.</p> : (
              <div className="mt-2 space-y-2">
                {detailHistory.map((entry) => {
                  const typeInfo = HISTORY_TYPE_LABEL[entry.tipo] ?? { label: entry.tipo, color: '#64748B' };
                  return (
                    <div key={entry.id} className="rounded-lg p-2.5" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: '#FFFFFF', color: typeInfo.color, border: `1px solid ${typeInfo.color}33` }}>{typeInfo.label}</span>
                        <span className="text-xs font-semibold" style={{ color: '#334155' }}>{entry.actor_nombre}</span>
                        {entry.pin_nombre && <span className="text-[10px]" style={{ color: '#94A3B8' }}>PIN de {entry.pin_nombre}</span>}
                        <span className="text-[10px] ml-auto" style={{ color: '#94A3B8' }}>{new Date(entry.created_at).toLocaleDateString('es-ES')} {new Date(entry.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      {entry.descripcion && entry.tipo !== 'anotacion' && <p className="text-xs mt-1.5 whitespace-pre-wrap" style={{ color: '#475569', lineHeight: 1.5 }}>{entry.descripcion}</p>}
                      {entry.estado_anterior && entry.estado_nuevo && entry.estado_anterior !== entry.estado_nuevo && <p className="text-[10px] mt-1" style={{ color: '#94A3B8' }}>{MAINTENANCE_STATUS[entry.estado_anterior as MaintenanceIncident['estado']]?.label ?? entry.estado_anterior} → {MAINTENANCE_STATUS[entry.estado_nuevo as MaintenanceIncident['estado']]?.label ?? entry.estado_nuevo}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5">
            <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748B' }}>Anotaciones</h4>
            {detailNotes.length === 0 && !detailLoading ? <p className="text-xs mt-2" style={{ color: '#94A3B8' }}>Todavía no hay anotaciones.</p> : (
              <div className="mt-2 space-y-2">
                {detailNotes.map((note) => <div key={note.id} className="rounded-lg p-2.5" style={{ backgroundColor: '#FFF7ED' }}><p className="text-xs whitespace-pre-wrap" style={{ color: '#334155', lineHeight: 1.5 }}>{note.contenido}</p><p className="text-[10px] mt-1" style={{ color: '#94A3B8' }}>{note.autor_nombre} · {new Date(note.created_at).toLocaleString('es-ES')}</p></div>)}
              </div>
            )}
            <div className="flex gap-2 mt-3">
              <textarea value={noteText} onChange={(event) => setNoteText(event.target.value)} rows={2} placeholder="Añadir una anotación para el seguimiento..." className="flex-1 px-3 py-2 rounded-lg text-xs outline-none resize-none" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', color: '#1E293B' }} />
              <button onClick={() => void addNote()} disabled={noteSaving || !noteText.trim()} className="self-end flex items-center justify-center gap-2 px-4 h-9 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#C2410C', color: '#FFFFFF' }}><Send size={14} /> {noteSaving ? 'Guardando...' : 'Guardar'}</button>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: '#64748B' }}>Añadir fotos</h4>
              <span className="text-[10px]" style={{ color: '#94A3B8' }}>Se guardan automáticamente</span>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => photoInputRef.current?.click()}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') photoInputRef.current?.click(); }}
              onDragEnter={(event) => { event.preventDefault(); setPhotoDragActive(true); }}
              onDragOver={(event) => { event.preventDefault(); setPhotoDragActive(true); }}
              onDragLeave={(event) => { event.preventDefault(); setPhotoDragActive(false); }}
              onDrop={(event) => { event.preventDefault(); setPhotoDragActive(false); addDetailPhotos(Array.from(event.dataTransfer.files)); }}
              className="mt-2 rounded-xl p-3 transition-colors cursor-pointer"
              style={{ backgroundColor: photoDragActive ? '#FFF7ED' : '#F8FAFC', border: `1px dashed ${photoDragActive ? '#C2410C' : '#CBD5E1'}` }}
            >
              <div className="flex gap-2 flex-wrap items-center">
                {newPhotos.map((photo, index) => <div key={photo.preview} className="relative w-16 h-16 rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}><img src={photo.preview} alt="Vista previa de la foto" className="w-full h-full object-cover" /><button onClick={(event) => { event.stopPropagation(); removeDetailPhoto(index); }} className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(15,23,42,0.6)', color: '#FFFFFF' }}><X size={11} /></button></div>)}
                {newPhotos.length < 5 && <div className="min-w-[150px] flex-1 flex items-center justify-center gap-2 py-4 px-3" style={{ color: '#64748B' }}><ImagePlus size={18} /><span className="text-xs">Haz clic o arrastra imágenes aquí</span></div>}
              </div>
              {photoUploading && <p className="text-[10px] mt-2" style={{ color: '#C2410C' }}>Guardando fotos...</p>}
              <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(event) => { addDetailPhotos(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
            </div>
            <div className="flex gap-2 mt-2">
              <button onClick={() => photoInputRef.current?.click()} disabled={photoUploading || newPhotos.length >= 5} className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#FFF7ED', color: '#9A3412', border: '1px solid #FED7AA' }}><ImagePlus size={14} /> Elegir imágenes</button>
              <button onClick={() => cameraInputRef.current?.click()} disabled={photoUploading || newPhotos.length >= 5} className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' }}><Camera size={14} /> Tomar foto</button>
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => { addDetailPhotos(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
              {newPhotos.length > 0 && !photoUploading && <button onClick={() => void uploadDetailPhotos(newPhotos)} className="px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: '#C2410C', color: '#FFFFFF' }}>Reintentar</button>}
            </div>
          </div>

          {detailIncident.estado !== 'resuelta' && (
            <div className="mt-5 flex justify-end">
              <button onClick={() => { setResolutionText(''); setResolutionPin(''); setPinError(''); setPinIncident(detailIncident); }} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><CheckCircle2 size={15} /> Finalizar incidencia</button>
            </div>
          )}
          {detailIncident.estado === 'resuelta' && detailIncident.resolucion && (
            <div className="mt-5 rounded-xl p-3" style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}>
              <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: '#166534' }}>Resolución</h4>
              <p className="text-xs mt-1.5 whitespace-pre-wrap" style={{ color: '#065F46', lineHeight: 1.55 }}>{detailIncident.resolucion}</p>
              <p className="text-[10px] mt-2" style={{ color: '#047857' }}>{detailIncident.resuelto_por_nombre}{detailIncident.resuelto_con_pin_nombre ? ` · PIN de ${detailIncident.resuelto_con_pin_nombre}` : ''}{detailIncident.fecha_resolucion ? ` · ${new Date(detailIncident.fecha_resolucion).toLocaleDateString('es-ES')} ${new Date(detailIncident.fecha_resolucion).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
            </div>
          )}
        </div>
      </div>}

      {pinIncident && <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-start gap-3 mb-4"><div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#ECFDF5' }}><KeyRound size={18} style={{ color: '#047857' }} /></div><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Finalizar incidencia</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>Explica qué ha pasado y cómo se ha resuelto. Quedará registrada con el titular del PIN.</p></div></div><textarea autoFocus value={resolutionText} onChange={(event) => setResolutionText(event.target.value)} rows={3} placeholder="Qué ha pasado y cómo se ha resuelto..." className="w-full px-3 py-2.5 rounded-lg text-sm outline-none resize-none" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} /><input type="password" inputMode="numeric" maxLength={12} placeholder="PIN" value={resolutionPin} onChange={(event) => setResolutionPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void resolveWithPin(); }} className="w-full mt-2 px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />{pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={() => setPinIncident(null)} className="px-4 py-2 rounded-lg text-sm cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => void resolveWithPin()} disabled={savingId === pinIncident.id} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}>{savingId === pinIncident.id ? 'Guardando...' : 'Finalizar'}</button></div></div></div>}
    </div>
  );
}

function EmptyState({ icon, text }: { icon: ReactNode; text: string }) {
  return <div className="flex flex-col items-center py-16 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', color: '#E2E8F0' }}>{icon}<p className="text-sm mt-3" style={{ color: '#94A3B8' }}>{text}</p></div>;
}
