import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import MantenimientoIncidencias from './MantenimientoIncidencias';
import {
  AlertCircle, Plus, X, Clock, Search, Building2, Calendar,
  AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Trash2, KeyRound, FileImage, UserRound, Wrench, Pencil,
} from 'lucide-react';

interface Props {
  isAdmin: boolean;
  centros: { id: string; nombre: string }[];
}

type FormKind = 'residente' | 'mantenimiento';

interface MaintenanceActivity {
  fecha: string;
  ubicacion: string;
  horas: string;
  importeMaterial: string;
  lugarCompra: string;
  tipoActividad: string;
  descripcion: string;
  observaciones: string;
}

function createMaintenanceActivity(): MaintenanceActivity {
  return {
    fecha: new Date().toISOString().slice(0, 10),
    ubicacion: '',
    horas: '',
    importeMaterial: '',
    lugarCompra: '',
    tipoActividad: '',
    descripcion: '',
    observaciones: '',
  };
}

interface Incidencia {
  id: string;
  usuario_servicio_id: string;
  usuario_servicio_ids: string[];
  centro_id: string | null;
  titulo: string;
  descripcion: string;
  resolucion: string;
  estado: string;
  prioridad: string;
  fecha: string;

  fecha_resolucion: string | null;
  creado_por_nombre: string;
  residente_nombre: string;
  centro_nombre: string | null;
}

const MONTH_NAMES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const DAY_NAMES = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];

function formatDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeSearchValue(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-ES');
}
const ESTADO_COLORS: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  pendiente: { bg: '#FEF3C7', text: '#92400E', dot: '#F59E0B', label: 'Pendiente' },
  urgente: { bg: '#FEE2E2', text: '#991B1B', dot: '#EF4444', label: 'Urgente' },
  resuelta: { bg: '#DCFCE7', text: '#166534', dot: '#22C55E', label: 'Resuelta' },
};


export default function CrmIncidenciasModule({ isAdmin, centros }: Props) {
  const [incidencias, setIncidencias] = useState<Incidencia[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterCentro, setFilterCentro] = useState('');
  const [filterEstado, setFilterEstado] = useState('');
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  const [searchQuery, setSearchQuery] = useState('');
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDateISO, setSelectedDateISO] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [incidentView, setIncidentView] = useState<'residente' | 'mantenimiento'>('residente');
  const [confirmDelete, setConfirmDelete] = useState<Incidencia | null>(null);

  // Residentes para el modal
  const [residentes, setResidentes] = useState<{ id: string; nombre: string }[]>([]);
  const [residentSearch, setResidentSearch] = useState('');

  // Form
  const [formResidentes, setFormResidentes] = useState<string[]>([]);
  const [formCentro, setFormCentro] = useState('');
  const [formTitulo, setFormTitulo] = useState('');
  const [formDescripcion, setFormDescripcion] = useState('');
  const [formResolucion, setFormResolucion] = useState('');
  const [formEstado, setFormEstado] = useState('pendiente');
  const [formPrioridad, setFormPrioridad] = useState('normal');
  const [editingIncident, setEditingIncident] = useState<Incidencia | null>(null);
  const [showIncidentPin, setShowIncidentPin] = useState(false);
  const [incidentPin, setIncidentPin] = useState('');
  const [incidentPinError, setIncidentPinError] = useState('');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formKind, setFormKind] = useState<FormKind>('residente');
  const [maintenancePhotos, setMaintenancePhotos] = useState<{ file: File; preview: string }[]>([]);
  const [maintenanceDragActive, setMaintenanceDragActive] = useState(false);
  const [showMaintenancePin, setShowMaintenancePin] = useState(false);
  const [maintenancePin, setMaintenancePin] = useState('');
  const [maintenancePinError, setMaintenancePinError] = useState('');
  const [maintenanceWorker, setMaintenanceWorker] = useState('');
  const [maintenanceGeneralObservations, setMaintenanceGeneralObservations] = useState('');
  const [maintenanceActivities, setMaintenanceActivities] = useState<MaintenanceActivity[]>([createMaintenanceActivity()]);
  const maintenanceFileRef = useRef<HTMLInputElement>(null);

  const loadIncidencias = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('crm_incidencias').select(`
      id, usuario_servicio_id, centro_id, titulo, descripcion, resolucion, estado, prioridad,
      fecha, fecha_resolucion, creado_por_nombre
    `);
    if (filterCentro) query = query.eq('centro_id', filterCentro);
    if (filterEstado) query = query.eq('estado', filterEstado);
    const { data } = await query.order('fecha', { ascending: false });
    const rows = (data ?? []) as Omit<Incidencia, 'residente_nombre' | 'centro_nombre' | 'usuario_servicio_ids'>[];

    const relationMap: Record<string, string[]> = {};
    if (rows.length > 0) {
      const { data: relationData } = await supabase
        .from('crm_incidencias_residentes')
        .select('incidencia_id, usuario_servicio_id')
        .in('incidencia_id', rows.map((row) => row.id));
      for (const relation of (relationData ?? []) as { incidencia_id: string; usuario_servicio_id: string }[]) {
        if (!relationMap[relation.incidencia_id]) relationMap[relation.incidencia_id] = [];
        relationMap[relation.incidencia_id].push(relation.usuario_servicio_id);
      }
    }

    // Fetch resident names
    const residentIds = [...new Set(rows.flatMap((row) => relationMap[row.id] ?? [row.usuario_servicio_id]))];
    let residentMap: Record<string, string> = {};
    if (residentIds.length > 0) {
      const { data: resData } = await supabase
        .from('usuarios_servicios')
        .select('id, nombre, apellidos')
        .in('id', residentIds);
      for (const r of (resData ?? []) as { id: string; nombre: string; apellidos: string | null }[]) {
        residentMap[r.id] = `${r.nombre} ${r.apellidos ?? ''}`.trim();
      }
    }

    // Fetch centro names
    const centroIds = [...new Set(rows.map(r => r.centro_id).filter(Boolean))] as string[];
    let centroMap: Record<string, string> = {};
    if (centroIds.length > 0) {
      const { data: centroData } = await supabase
        .from('centros')
        .select('id, nombre')
        .in('id', centroIds);
      for (const c of (centroData ?? []) as { id: string; nombre: string }[]) {
        centroMap[c.id] = c.nombre;
      }
    }

    const fullRows: Incidencia[] = rows.map(r => {
      const residentIdsForIncident = relationMap[r.id] ?? [r.usuario_servicio_id];
      return {
        ...r,
        usuario_servicio_ids: residentIdsForIncident,
        residente_nombre: residentIdsForIncident.map((id) => residentMap[id] ?? 'Desconocido').join(', '),
        centro_nombre: r.centro_id ? (centroMap[r.centro_id] ?? null) : null,
      };
    });
    setIncidencias(fullRows);
    setLoading(false);
  }, [filterCentro, filterEstado]);

  const loadResidentes = useCallback(async () => {
    const { data } = await supabase.rpc('get_my_crm_pacientes');
    setResidentes(((data ?? []) as { id: string; nombre: string; apellidos: string | null }[]).map(r => ({
      id: r.id,
      nombre: `${r.nombre} ${r.apellidos ?? ''}`.trim(),
    })));
  }, []);

  useEffect(() => { loadIncidencias(); }, [loadIncidencias]);
  useEffect(() => { loadResidentes(); }, [loadResidentes]);

  const filteredResidentes = residentes.filter((residente) =>
    normalizeSearchValue(residente.nombre).includes(normalizeSearchValue(residentSearch.trim()))
  );

  // Filter by year and search
  const filteredIncidencias = incidencias.filter(i => {
    const incYear = new Date(i.fecha).getFullYear();
    if (incYear !== filterYear) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!i.titulo.toLowerCase().includes(q) && !i.residente_nombre.toLowerCase().includes(q) && !i.descripcion.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const displayedIncidencias = selectedDateISO
    ? filteredIncidencias.filter((incidencia) => formatDateISO(new Date(incidencia.fecha)) === selectedDateISO)
    : filteredIncidencias;

  // Calendar
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();
  const todayISO = formatDateISO(new Date());
  const calendarCells: { date: Date | null; iso: string | null }[] = [];
  for (let i = 0; i < startOffset; i++) calendarCells.push({ date: null, iso: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    calendarCells.push({ date, iso: formatDateISO(date) });
  }

  // Map incidencias by date for calendar
  const incByDate: Record<string, Incidencia[]> = {};
  for (const inc of filteredIncidencias) {
    const iso = formatDateISO(new Date(inc.fecha));
    if (!incByDate[iso]) incByDate[iso] = [];
    incByDate[iso].push(inc);
  }

  // Determine dot color for a date (urgente > pendiente > resuelta)
  function dateDotColor(incs: Incidencia[]): string | null {
    if (incs.length === 0) return null;
    if (incs.some(i => i.estado === 'urgente')) return '#EF4444';
    if (incs.some(i => i.estado === 'pendiente')) return '#F59E0B';
    if (incs.some(i => i.estado === 'resuelta')) return '#22C55E';
    return null;
  }

  const prevMonth = () => {
    setCalendarDate(new Date(year, month - 1, 1));
    setSelectedDateISO(null);
  };
  const nextMonth = () => {
    setCalendarDate(new Date(year, month + 1, 1));
    setSelectedDateISO(null);
  };
  const goToday = () => {
    const today = new Date();
    setCalendarDate(today);
    setSelectedDateISO(formatDateISO(today));
  };
  const clearDateFilter = () => setSelectedDateISO(null);

  // Stats
  const stats = {
    total: displayedIncidencias.length,
    pendientes: displayedIncidencias.filter(i => i.estado === 'pendiente').length,
    urgentes: displayedIncidencias.filter(i => i.estado === 'urgente').length,
    resueltas: displayedIncidencias.filter(i => i.estado === 'resuelta').length,
  noResueltas: displayedIncidencias.filter(i => i.estado !== 'resuelta').length,
  tasaResolucion: displayedIncidencias.length > 0
      ? Math.round((displayedIncidencias.filter(i => i.estado === 'resuelta').length / displayedIncidencias.length) * 100)
      : 0,
  };

  const addMaintenancePhotos = (files: File[]) => {
    setMaintenancePhotos((previous) => {
      const next = [...previous];
      for (const file of files) {
        if (next.length >= 5) break;
        if (!file.type.startsWith('image/')) continue;
        if (file.size > 10 * 1024 * 1024) continue;
        next.push({ file, preview: URL.createObjectURL(file) });
      }
      return next;
    });
  };

  const removeMaintenancePhoto = (index: number) => {
    setMaintenancePhotos((previous) => {
      const photo = previous[index];
      if (photo) URL.revokeObjectURL(photo.preview);
      return previous.filter((_, photoIndex) => photoIndex !== index);
    });
  };

  async function handleSave() {
    if (formKind === 'mantenimiento') {
      if (!formCentro) { setFormError('Selecciona el centro del parte'); return; }
      if (!maintenanceWorker.trim()) { setFormError('Indica el trabajador del parte'); return; }
      if (!formDescripcion.trim()) { setFormError('Describe la incidencia'); return; }
      if (maintenanceActivities.some((activity) => !activity.fecha || !activity.descripcion.trim())) { setFormError('Completa la fecha y la descripción de cada actividad'); return; }
      setFormError('');
      setMaintenancePin('');
      setMaintenancePinError('');
      setShowMaintenancePin(true);
      return;
    }
    if (formResidentes.length === 0) { setFormError('Selecciona al menos un residente'); return; }
    if (!formTitulo.trim()) { setFormError('El título es obligatorio'); return; }
    setFormError('');
    setIncidentPin('');
    setIncidentPinError('');
    setShowIncidentPin(true);
  }

  async function handleSaveIncidentWithPin() {
    if (!incidentPin.trim()) { setIncidentPinError('Introduce el PIN para continuar.'); return; }
    setFormSaving(true);
    setIncidentPinError('');
    try {
      const rpcName = editingIncident ? 'crm_editar_incidencia' : 'crm_crear_incidencia';
      const rpcArgs = editingIncident
        ? {
            p_incidencia_id: editingIncident.id,
            p_residente_ids: formResidentes,
            p_centro_id: formCentro || null,
            p_titulo: formTitulo.trim(),
            p_descripcion: formDescripcion.trim(),
            p_resolucion: formResolucion.trim(),
            p_estado: formEstado,
            p_prioridad: formPrioridad,
            p_pin: incidentPin.trim(),
          }
        : {
            p_residente_ids: formResidentes,
            p_centro_id: formCentro || null,
            p_titulo: formTitulo.trim(),
            p_descripcion: formDescripcion.trim(),
            p_resolucion: formResolucion.trim(),
            p_estado: formEstado,
            p_prioridad: formPrioridad,
            p_pin: incidentPin.trim(),
          };
      const { error } = await supabase.rpc(rpcName, rpcArgs);
      if (error) throw error;
      setShowIncidentPin(false);
      setShowModal(false);
      setEditingIncident(null);
      setIncidentPin('');
      await loadIncidencias();
    } catch (error) {
      console.error('resident incident save failed', error);
      const message = error instanceof Error ? error.message : '';
      setIncidentPinError(message.includes('PIN_INVALID') ? 'El PIN no es válido.' : 'No se pudo guardar la incidencia. Comprueba los datos e inténtalo de nuevo.');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleSaveMaintenanceWithPin() {
    if (!maintenancePin.trim()) { setMaintenancePinError('Introduce el PIN para continuar.'); return; }
    setFormSaving(true);
    setMaintenancePinError('');
    try {
      const { data, error } = await supabase.rpc('mantenimiento_crear_incidencia', {
        p_centro_id: formCentro,
        p_descripcion: formDescripcion.trim(),
        p_pin: maintenancePin.trim(),
        p_parte_datos: {
          trabajador: maintenanceWorker.trim(),
          observacionesGenerales: maintenanceGeneralObservations.trim(),
          actividades: maintenanceActivities.map((activity) => ({
            fecha: activity.fecha,
            ubicacion: activity.ubicacion.trim(),
            horas: activity.horas.trim(),
            importeMaterial: activity.importeMaterial.trim(),
            lugarCompra: activity.lugarCompra.trim(),
            tipoActividad: activity.tipoActividad.trim(),
            descripcion: activity.descripcion.trim(),
            observaciones: activity.observaciones.trim(),
          })),
        },
      });
      if (error) throw error;
      const created = Array.isArray(data) ? data[0] as { incidencia_id: string; numero: string } | undefined : data as { incidencia_id: string; numero: string } | null;
      if (!created?.incidencia_id) throw new Error('Missing incident id');

      for (const photo of maintenancePhotos) {
        const safeName = photo.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `mantenimiento/${created.incidencia_id}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from('incidencias-fotos').upload(path, photo.file, {
          upsert: false,
          contentType: photo.file.type,
        });
        if (uploadError) throw uploadError;
        const { error: photoError } = await supabase.rpc('mantenimiento_registrar_foto', {
          p_incidencia_id: created.incidencia_id,
          p_storage_path: path,
          p_nombre_archivo: photo.file.name,
        });
        if (photoError) throw photoError;
      }

      maintenancePhotos.forEach((photo) => URL.revokeObjectURL(photo.preview));
      setMaintenancePhotos([]);
      setShowMaintenancePin(false);
      setShowModal(false);
      setMaintenancePin('');
    } catch (error) {
      console.error('maintenance incident create failed', error);
      setMaintenancePinError('No se pudo guardar la incidencia. Comprueba el PIN e inténtalo de nuevo.');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleDelete(inc: Incidencia) {
    await supabase.from('crm_incidencias').delete().eq('id', inc.id);
    setConfirmDelete(null);
    await loadIncidencias();
  }

  const availableYears = [...new Set(incidencias.map(i => new Date(i.fecha).getFullYear()))].sort((a, b) => b - a);
  if (!availableYears.includes(filterYear)) availableYears.unshift(filterYear);

  const openNewIncident = () => {
    setShowModal(true);
    setShowMaintenancePin(false);
    setShowIncidentPin(false);
    setEditingIncident(null);
    setFormKind(incidentView);
    setFormError('');
    setResidentSearch('');
    setFormResidentes([]);
    setFormCentro('');
    setFormTitulo('');
    setFormDescripcion('');
    setFormResolucion('');
    setFormEstado('pendiente');
    setFormPrioridad('normal');
    setMaintenancePin('');
    setMaintenancePinError('');
    setMaintenanceWorker('');
    setMaintenanceGeneralObservations('');
    setMaintenanceActivities([createMaintenanceActivity()]);
    setIncidentPin('');
    setIncidentPinError('');
  };

  const openEditIncident = (inc: Incidencia) => {
    setEditingIncident(inc);
    setFormKind('residente');
    setFormError('');
    setResidentSearch('');
    setFormResidentes(inc.usuario_servicio_ids);
    setFormCentro(inc.centro_id ?? '');
    setFormTitulo(inc.titulo);
    setFormDescripcion(inc.descripcion ?? '');
    setFormResolucion(inc.resolucion ?? '');
    setFormEstado(inc.estado);
    setFormPrioridad(inc.prioridad);
    setIncidentPin('');
    setIncidentPinError('');
    setShowIncidentPin(false);
    setShowModal(true);
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Incidencias</h2>
          <p className="text-sm" style={{ color: '#64748B' }}>{incidentView === 'residente' ? 'Incidencias de residentes por centro' : 'Incidencias de mantenimiento por centro'}</p>
        </div>
        <button onClick={openNewIncident}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all"
          style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
          <Plus size={14} /> Nueva incidencia
        </button>
      </div>

      <div className="flex gap-1 p-1 rounded-xl w-fit" style={{ backgroundColor: '#E0F2FE' }}>
        <button onClick={() => setIncidentView('residente')} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors" style={{ backgroundColor: incidentView === 'residente' ? '#FFFFFF' : 'transparent', color: incidentView === 'residente' ? '#0369A1' : '#64748B', boxShadow: incidentView === 'residente' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none' }}>
          <UserRound size={15} /> Residente
        </button>
        <button onClick={() => setIncidentView('mantenimiento')} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors" style={{ backgroundColor: incidentView === 'mantenimiento' ? '#FFFFFF' : 'transparent', color: incidentView === 'mantenimiento' ? '#C2410C' : '#64748B', boxShadow: incidentView === 'mantenimiento' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none' }}>
          <Wrench size={15} /> Mantenimiento
        </button>
      </div>

      {incidentView === 'residente' ? <>
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <Search size={16} style={{ color: '#64748B' }} />
          <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            placeholder="Buscar por título, residente o descripción..."
            className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} />
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <Building2 size={16} style={{ color: '#64748B' }} />
          <select value={filterCentro} onChange={e => setFilterCentro(e.target.value)}
            className="bg-transparent text-sm outline-none cursor-pointer min-w-[120px]" style={{ color: '#0F172A' }}>
            <option value="">Todos los centros</option>
            {centros.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <Calendar size={16} style={{ color: '#64748B' }} />
          <select value={filterYear} onChange={e => setFilterYear(Number(e.target.value))}
            className="bg-transparent text-sm outline-none cursor-pointer min-w-[80px]" style={{ color: '#0F172A' }}>
            {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <AlertCircle size={16} style={{ color: '#64748B' }} />
          <select value={filterEstado} onChange={e => setFilterEstado(e.target.value)}
            className="bg-transparent text-sm outline-none cursor-pointer min-w-[100px]" style={{ color: '#0F172A' }}>
            <option value="">Todos</option>
            <option value="pendiente">Pendientes</option>
            <option value="urgente">Urgentes</option>
            <option value="resuelta">Resueltas</option>
          </select>
        </div>
      </div>

      {/* Stats summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <p className="text-xs" style={{ color: '#94A3B8' }}>Total</p>
          <p className="text-2xl font-bold" style={{ color: '#0F172A' }}>{stats.total}</p>
        </div>
        <div className="rounded-xl p-4" style={{ backgroundColor: '#FEF3C7', border: '1px solid #FDE68A' }}>
          <p className="text-xs" style={{ color: '#92400E' }}>Pendientes</p>
          <p className="text-2xl font-bold" style={{ color: '#92400E' }}>{stats.pendientes}</p>
        </div>
        <div className="rounded-xl p-4" style={{ backgroundColor: '#FEE2E2', border: '1px solid #FECACA' }}>
          <p className="text-xs" style={{ color: '#991B1B' }}>Urgentes</p>
          <p className="text-2xl font-bold" style={{ color: '#991B1B' }}>{stats.urgentes}</p>
        </div>
        <div className="rounded-xl p-4" style={{ backgroundColor: '#DCFCE7', border: '1px solid #BBF7D0' }}>
          <p className="text-xs" style={{ color: '#166534' }}>Resueltas</p>
          <p className="text-2xl font-bold" style={{ color: '#166534' }}>{stats.resueltas}</p>
        </div>
        <div className="rounded-xl p-4" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
          <p className="text-xs" style={{ color: '#1E40AF' }}>Tasa resolución</p>
          <p className="text-2xl font-bold" style={{ color: '#1E40AF' }}>{stats.tasaResolucion}%</p>
        </div>
      </div>

      {/* Calendar + List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Calendar */}
        <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</h3>
            <div className="flex items-center gap-1">
              <button onClick={prevMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronLeft size={16} /></button>
              <button onClick={goToday} className="px-2 py-1 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Hoy</button>
              <button onClick={nextMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronRight size={16} /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-2">
            {DAY_NAMES.map(d => <div key={d} className="text-center text-xs font-semibold py-1" style={{ color: '#94A3B8' }}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, i) => {
              if (!cell.date || !cell.iso) return <div key={i} className="aspect-square" />;
              const isToday = cell.iso === todayISO;
              const isSelected = cell.iso === selectedDateISO;
              const incs = incByDate[cell.iso] ?? [];
              const dotColor = dateDotColor(incs);
              return (
                <button key={i} type="button" onClick={() => setSelectedDateISO(isSelected ? null : cell.iso)}
                  className="aspect-square rounded-lg flex flex-col items-center justify-center text-xs relative cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isSelected ? '#0369A1' : isToday ? '#EFF6FF' : '#F8FAFC',
                    color: isSelected ? '#FFFFFF' : isToday ? '#0369A1' : '#475569',
                    border: isSelected ? '1px solid #0369A1' : isToday ? '1px solid #BFDBFE' : '1px solid transparent',
                    boxShadow: isSelected ? '0 2px 6px rgba(3,105,161,0.35)' : 'none',
                  }}
                  title={incs.length > 0 ? `${incs.length} incidencia(s)` : ''}>
                  <span className="font-medium">{cell.date!.getDate()}</span>
                  {dotColor && <span className="absolute bottom-1 w-2 h-2 rounded-full" style={{ backgroundColor: isSelected ? '#FFFFFF' : dotColor }} />}
                  {incs.length > 1 && <span className="absolute top-0.5 right-1 text-[8px] font-bold" style={{ color: isSelected ? '#FFFFFF' : '#94A3B8' }}>{incs.length}</span>}
                </button>
              );
            })}
          </div>
          {/* Legend */}
          <div className="flex items-center gap-4 mt-4 pt-3" style={{ borderTop: '1px solid #F1F5F9' }}>
            <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#F59E0B' }} /><span className="text-xs" style={{ color: '#64748B' }}>Pendiente</span></div>
            <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#EF4444' }} /><span className="text-xs" style={{ color: '#64748B' }}>Urgente</span></div>
            <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#22C55E' }} /><span className="text-xs" style={{ color: '#64748B' }}>Resuelta</span></div>
          </div>
        </div>

        {/* List */}
        <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>Listado de incidencias ({filterYear})</h3>
              {selectedDateISO && (
                <span className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}>
                  {new Date(`${selectedDateISO}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  <button type="button" onClick={clearDateFilter} className="flex items-center justify-center cursor-pointer" style={{ color: '#0369A1' }} aria-label="Quitar filtro de día"><X size={12} /></button>
                </span>
              )}
            </div>
            <span className="text-xs" style={{ color: '#94A3B8' }}>{displayedIncidencias.length} registro(s)</span>
          </div>
          {loading ? (
            <div className="text-center py-8"><Clock size={20} className="mx-auto mb-2 animate-spin" style={{ color: '#0369A1' }} /><p className="text-xs" style={{ color: '#64748B' }}>Cargando...</p></div>
          ) : displayedIncidencias.length === 0 ? (
            <div className="text-center py-8"><AlertCircle size={28} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} /><p className="text-xs font-medium" style={{ color: '#475569' }}>{selectedDateISO ? `Sin incidencias el ${new Date(`${selectedDateISO}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}` : `Sin incidencias en ${filterYear}`}</p></div>
          ) : (
            <div className="space-y-3 max-h-[450px] overflow-y-auto">
              {displayedIncidencias.map(inc => {
                const colors = ESTADO_COLORS[inc.estado] ?? ESTADO_COLORS.pendiente;
                return (
                  <div key={inc.id} className="rounded-xl p-4" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-md" style={{ backgroundColor: colors.bg, color: colors.text }}>{colors.label}</span>
                          {inc.prioridad === 'alta' && <span className="text-xs font-bold px-2 py-0.5 rounded-md" style={{ backgroundColor: '#FEE2E2', color: '#991B1B' }}>Alta prioridad</span>}
                        </div>
                        <p className="text-sm font-semibold" style={{ color: '#0F172A' }}>{inc.titulo}</p>
                        <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>{inc.residente_nombre}{inc.centro_nombre && ` · ${inc.centro_nombre}`}</p>
                      </div>
                      <span className="text-xs flex-shrink-0" style={{ color: '#94A3B8' }}>{new Date(inc.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>
                    </div>
                    {inc.descripcion && <p className="text-xs mb-2" style={{ color: '#475569' }}>{inc.descripcion}</p>}
                    {inc.resolucion && <p className="text-xs mb-2" style={{ color: '#166534' }}><span className="font-semibold">Resolución:</span> {inc.resolucion}</p>}
                    <div className="flex items-center gap-2 pt-2" style={{ borderTop: '1px solid #F1F5F9' }}>
                      <button onClick={() => openEditIncident(inc)} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:bg-blue-50" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}><Pencil size={12} /> Editar</button>
                      {inc.fecha_resolucion && <span className="text-xs flex items-center gap-1" style={{ color: '#22C55E' }}><CheckCircle2 size={12} /> {new Date(inc.fecha_resolucion).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}</span>}
                      {isAdmin && <button onClick={() => setConfirmDelete(inc)} className="ml-auto w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-red-50" style={{ color: '#DC2626' }}><Trash2 size={13} /></button>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      </> : <MantenimientoIncidencias embedded maintenanceOnly />}

      {/* Modal: Nueva incidencia */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-lg rounded-2xl p-6 max-h-[90vh] overflow-y-auto" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingIncident ? 'Editar incidencia' : 'Nueva incidencia'}</h3>
              <button onClick={() => setShowModal(false)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><X size={14} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Tipo de incidencia</label>
                <div className="grid grid-cols-2 gap-2">
                  {([{ id: 'residente' as FormKind, label: 'Residente' }, { id: 'mantenimiento' as FormKind, label: 'Mantenimiento' }]).map((kind) => (
                    <button key={kind.id} type="button" onClick={() => { setFormKind(kind.id); setFormError(''); }}
                      className="flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-sm font-semibold cursor-pointer transition-all"
                      style={{ backgroundColor: formKind === kind.id ? (kind.id === 'mantenimiento' ? '#FFF7ED' : '#EFF6FF') : '#F8FAFC', color: formKind === kind.id ? (kind.id === 'mantenimiento' ? '#C2410C' : '#0369A1') : '#64748B', border: `1.5px solid ${formKind === kind.id ? (kind.id === 'mantenimiento' ? '#FDBA74' : '#93C5FD') : '#E2E8F0'}` }}>
                      {kind.id === 'mantenimiento' ? <Wrench size={15} /> : <UserRound size={15} />}{kind.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className={formKind === 'residente' ? 'space-y-4' : 'hidden'}>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Residentes * <span className="font-normal">(puedes seleccionar varios)</span></label>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg mb-2" style={{ border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF' }}>
                  <Search size={15} style={{ color: '#64748B' }} />
                  <input
                    type="text"
                    value={residentSearch}
                    onChange={(event) => setResidentSearch(event.target.value)}
                    placeholder="Buscar por nombre..."
                    className="flex-1 bg-transparent text-sm outline-none"
                    style={{ color: '#0F172A' }}
                  />
                  {residentSearch && <button type="button" onClick={() => setResidentSearch('')} className="cursor-pointer" style={{ color: '#94A3B8' }} aria-label="Limpiar búsqueda"><X size={14} /></button>}
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 rounded-lg p-1" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                  {filteredResidentes.length === 0 ? (
                    <p className="px-3 py-3 text-xs" style={{ color: '#64748B' }}>No se encontraron residentes.</p>
                  ) : filteredResidentes.map((residente) => {
                    const selected = formResidentes.includes(residente.id);
                    return <button key={residente.id} type="button" onClick={() => setFormResidentes((current) => selected ? current.filter((id) => id !== residente.id) : [...current, residente.id])}
                      className="w-full text-left px-3 py-2 rounded-md text-sm cursor-pointer transition-colors"
                      style={{ backgroundColor: selected ? '#DBEAFE' : 'transparent', color: selected ? '#1D4ED8' : '#475569', border: `1px solid ${selected ? '#93C5FD' : 'transparent'}` }}>
                      <span className="mr-2">{selected ? '✓' : '○'}</span>{residente.nombre}
                    </button>;
                  })}
                </div>
                <p className="text-xs mt-1" style={{ color: '#64748B' }}>{formResidentes.length === 0 ? 'No hay residentes seleccionados' : `${formResidentes.length} residente(s) seleccionado(s). Puedes seguir buscando y añadir más.`}</p>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Centro</label>
                <select value={formCentro} onChange={e => setFormCentro(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}>
                  <option value="">Sin centro específico</option>
                  {centros.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Título *</label>
                <input type="text" value={formTitulo} onChange={e => setFormTitulo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}
                  placeholder="Ej: Caída en la habitación..." autoFocus />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Descripción</label>
                <textarea value={formDescripcion} onChange={e => setFormDescripcion(e.target.value)} rows={3}
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}
                  placeholder="Describe la incidencia..." />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Resolución</label>
                <textarea value={formResolucion} onChange={e => setFormResolucion(e.target.value)} rows={3}
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}
                  placeholder="Indica cómo se ha resuelto o qué medidas se han tomado..." />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Estado</label>
                  <select value={formEstado} onChange={e => setFormEstado(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}>
                    <option value="pendiente">Pendiente</option>
                    <option value="urgente">Urgente</option>
                    <option value="resuelta">Resuelta</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Prioridad</label>
                  <select value={formPrioridad} onChange={e => setFormPrioridad(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}>
                    <option value="normal">Normal</option>
                    <option value="alta">Alta</option>
                  </select>
                </div>
              </div>
              </div>
              {formKind === 'mantenimiento' && (
                <div className="space-y-4">
                  <div className="rounded-xl px-3 py-2.5" style={{ backgroundColor: '#FFF7ED', border: '1px solid #FED7AA' }}>
                    <p className="text-xs" style={{ color: '#9A3412' }}>El parte quedará vinculado al centro, a la persona que lo registra y al perfil de Mantenimiento.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Trabajador *</label>
                    <input value={maintenanceWorker} onChange={(event) => setMaintenanceWorker(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }} placeholder="Nombre del trabajador" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Centro *</label>
                    <select value={formCentro} onChange={(event) => setFormCentro(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}>
                      <option value="">Selecciona un centro...</option>
                      {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Descripción general *</label>
                    <textarea value={formDescripcion} onChange={(event) => setFormDescripcion(event.target.value)} rows={3} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }} placeholder="Describe el trabajo o incidencia general..." />
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium" style={{ color: '#475569' }}>Actividades realizadas *</label>
                      <button type="button" onClick={() => setMaintenanceActivities((current) => [...current, createMaintenanceActivity()])} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: '#FFF7ED', color: '#9A3412', border: '1px solid #FED7AA' }}>Añadir actividad</button>
                    </div>
                    {maintenanceActivities.map((activity, index) => (
                      <div key={index} className="rounded-xl p-3 space-y-2.5" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold" style={{ color: '#334155' }}>Actividad {index + 1}</span>
                          {maintenanceActivities.length > 1 && <button type="button" onClick={() => setMaintenanceActivities((current) => current.filter((_, activityIndex) => activityIndex !== index))} className="text-xs cursor-pointer" style={{ color: '#B91C1C' }}>Eliminar</button>}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="date" value={activity.fecha} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, fecha: event.target.value } : item))} className="px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} />
                          <select value={activity.tipoActividad} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, tipoActividad: event.target.value } : item))} className="px-2.5 py-2 rounded-lg text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }}>
                            <option value="">Tipo de trabajo</option><option>Fontanería</option><option>Electricidad</option><option>Albañilería</option><option>Pintura</option><option>Carpintería</option><option>Cerrajería</option><option>Climatización</option><option>Jardinería</option><option>Limpieza</option><option>Electrodomésticos</option><option>Otros</option>
                          </select>
                        </div>
                        <input value={activity.ubicacion} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, ubicacion: event.target.value } : item))} className="w-full px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Centro, cliente o ubicación" />
                        <div className="grid grid-cols-3 gap-2">
                          <input type="number" min="0" step="0.25" value={activity.horas} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, horas: event.target.value } : item))} className="px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Horas" />
                          <input type="number" min="0" step="0.01" value={activity.importeMaterial} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, importeMaterial: event.target.value } : item))} className="px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Importe material" />
                          <input value={activity.lugarCompra} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, lugarCompra: event.target.value } : item))} className="px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Lugar de compra" />
                        </div>
                        <textarea value={activity.descripcion} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, descripcion: event.target.value } : item))} rows={2} className="w-full px-2.5 py-2 rounded-lg text-xs outline-none resize-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Descripción detallada de la actividad *" />
                        <input value={activity.observaciones} onChange={(event) => setMaintenanceActivities((current) => current.map((item, activityIndex) => activityIndex === index ? { ...item, observaciones: event.target.value } : item))} className="w-full px-2.5 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} placeholder="Observaciones" />
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Observaciones generales</label>
                    <textarea value={maintenanceGeneralObservations} onChange={(event) => setMaintenanceGeneralObservations(event.target.value)} rows={2} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }} placeholder="Observaciones generales del parte..." />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Fotos (máximo 5, 10 MB por foto)</label>
                    <input ref={maintenanceFileRef} type="file" accept="image/*" multiple className="hidden" onChange={(event) => { addMaintenancePhotos(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
                    {maintenancePhotos.length > 0 && <div className="grid grid-cols-3 gap-2 mb-3">{maintenancePhotos.map((photo, index) => <div key={photo.preview} className="relative aspect-square rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}><img src={photo.preview} alt={`Foto ${index + 1}`} className="w-full h-full object-cover" /><button type="button" onClick={() => removeMaintenancePhoto(index)} className="absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(15,23,42,0.75)', color: '#FFFFFF' }}><X size={12} /></button></div>)}</div>}
                    {maintenancePhotos.length < 5 && <button type="button" onClick={() => maintenanceFileRef.current?.click()} onDragEnter={(event) => { event.preventDefault(); setMaintenanceDragActive(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setMaintenanceDragActive(false)} onDrop={(event) => { event.preventDefault(); setMaintenanceDragActive(false); addMaintenancePhotos(Array.from(event.dataTransfer.files)); }} className="w-full flex flex-col items-center gap-2 py-6 rounded-xl cursor-pointer transition-colors" style={{ border: `2px dashed ${maintenanceDragActive ? '#C2410C' : '#CBD5E1'}`, backgroundColor: maintenanceDragActive ? '#FFF7ED' : '#F8FAFC' }}><FileImage size={24} style={{ color: maintenanceDragActive ? '#C2410C' : '#94A3B8' }} /><span className="text-xs" style={{ color: '#64748B' }}>Arrastra las fotos aquí o pulsa para seleccionarlas</span></button>}
                  </div>
                </div>
              )}
              {formError && <p className="text-xs" style={{ color: '#DC2626' }}>{formError}</p>}
              <div className="flex gap-2">
                <button onClick={handleSave} disabled={formSaving}
                  className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all disabled:opacity-60"
                  style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
                  {formSaving ? 'Guardando...' : 'Continuar con PIN'}
                </button>
                <button onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showIncidentPin && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#EFF6FF' }}><KeyRound size={18} style={{ color: '#0369A1' }} /></div>
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingIncident ? 'Confirmar edición' : 'Confirmar incidencia'}</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>Introduce un PIN activo para guardar la incidencia y dejar constancia de quién {editingIncident ? 'la edita' : 'la registra'}.</p></div>
            </div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label>
            <input autoFocus type="password" inputMode="numeric" maxLength={12} value={incidentPin} onChange={(event) => setIncidentPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void handleSaveIncidentWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />
            {incidentPinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{incidentPinError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setShowIncidentPin(false); setIncidentPin(''); setIncidentPinError(''); }} disabled={formSaving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={() => void handleSaveIncidentWithPin()} disabled={formSaving} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>{formSaving ? 'Guardando...' : editingIncident ? 'Guardar cambios' : 'Guardar incidencia'}</button>
            </div>
          </div>
        </div>
      )}

      {showMaintenancePin && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#FFF7ED' }}><KeyRound size={18} style={{ color: '#C2410C' }} /></div>
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar incidencia</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>Introduce un PIN activo para registrar la incidencia y dejar constancia de quién la crea.</p></div>
            </div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label>
            <input autoFocus type="password" inputMode="numeric" maxLength={12} value={maintenancePin} onChange={(event) => setMaintenancePin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void handleSaveMaintenanceWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />
            {maintenancePinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{maintenancePinError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setShowMaintenancePin(false); setMaintenancePin(''); setMaintenancePinError(''); }} disabled={formSaving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={() => void handleSaveMaintenanceWithPin()} disabled={formSaving} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#C2410C', color: '#FFFFFF' }}>{formSaving ? 'Guardando...' : 'Guardar incidencia'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm delete */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-2xl p-6" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ backgroundColor: '#FEE2E2' }}>
                <AlertTriangle size={16} style={{ color: '#DC2626' }} />
              </div>
              <div>
                <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>Eliminar incidencia</h3>
                <p className="text-xs mt-0.5" style={{ color: '#94A3B8' }}>Esta acción no se puede deshacer</p>
              </div>
            </div>
            <p className="text-sm mb-4" style={{ color: '#475569' }}>Vas a eliminar <span className="font-semibold" style={{ color: '#0F172A' }}>{confirmDelete.titulo}</span></p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirmDelete(null)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={() => handleDelete(confirmDelete)} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>
                <Trash2 size={14} /> Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
