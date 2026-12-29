import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { Plus, X, Trash2, Clock, Calendar, Search, ChevronLeft, ChevronRight, Pencil } from 'lucide-react';

interface Props {
  isAdmin: boolean;
  centros: { id: string; nombre: string }[];
}

interface Actividad {
  id: string;
  centro_id: string | null;
  titulo: string;
  descripcion: string;
  tipo: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  responsable_nombre: string;
}

type FormActividad = Omit<Actividad, 'id'>;

const TIPO_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  taller: { label: 'Taller', color: '#0369A1', bg: '#EFF6FF' },
  actividad: { label: 'Actividad', color: '#16A34A', bg: '#F0FDF4' },
  ocio: { label: 'Ocio', color: '#D97706', bg: '#FFFBEB' },
  terapia: { label: 'Terapia', color: '#7C3AED', bg: '#F5F3FF' },
  formacion: { label: 'Formación', color: '#0369A1', bg: '#EFF6FF' },
  otra: { label: 'Otra', color: '#475569', bg: '#F1F5F9' },
};

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function formatDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function emptyForm(date = formatDateISO(new Date())): FormActividad {
  return {
    centro_id: null,
    titulo: '',
    descripcion: '',
    tipo: 'taller',
    fecha: date,
    hora_inicio: '',
    hora_fin: '',
    responsable_nombre: '',
  };
}

export default function CrmActividadesModule({ isAdmin, centros }: Props) {
  const [actividades, setActividades] = useState<Actividad[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingActividad, setEditingActividad] = useState<Actividad | null>(null);
  const [search, setSearch] = useState('');
  const [filterCentro, setFilterCentro] = useState('');
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDateISO, setSelectedDateISO] = useState<string | null>(null);
  const [form, setForm] = useState<FormActividad>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('crm_actividades')
      .select('*')
      .order('fecha', { ascending: false });
    setActividades((data ?? []) as Actividad[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  function openNewForm() {
    setEditingActividad(null);
    setForm(emptyForm(selectedDateISO ?? formatDateISO(new Date())));
    setError('');
    setShowForm(true);
  }

  function openEditForm(actividad: Actividad) {
    setEditingActividad(actividad);
    setForm({
      centro_id: actividad.centro_id,
      titulo: actividad.titulo,
      descripcion: actividad.descripcion ?? '',
      tipo: actividad.tipo,
      fecha: actividad.fecha,
      hora_inicio: actividad.hora_inicio ?? '',
      hora_fin: actividad.hora_fin ?? '',
      responsable_nombre: actividad.responsable_nombre ?? '',
    });
    setError('');
    setShowForm(true);
  }

  async function handleSave() {
    if (!form.titulo.trim()) { setError('El título es obligatorio'); return; }
    setSaving(true);
    setError('');

    const payload = { ...form, centro_id: form.centro_id || null };
    const result = editingActividad
      ? await supabase.from('crm_actividades').update(payload).eq('id', editingActividad.id)
      : await supabase.from('crm_actividades').insert(payload);

    if (result.error) {
      setError('No se pudo guardar la actividad');
    } else {
      setShowForm(false);
      setEditingActividad(null);
      setForm(emptyForm());
      await load();
    }
    setSaving(false);
  }

  async function handleDelete(id: string) {
    await supabase.from('crm_actividades').delete().eq('id', id);
    await load();
  }

  const filtered = actividades.filter((actividad) => {
    if (filterCentro && actividad.centro_id !== filterCentro) return false;
    if (search) {
      const query = search.toLowerCase();
      if (!actividad.titulo.toLowerCase().includes(query) && !(actividad.descripcion ?? '').toLowerCase().includes(query)) return false;
    }
    return true;
  });

  const displayed = selectedDateISO
    ? filtered.filter((actividad) => actividad.fecha.slice(0, 10) === selectedDateISO)
    : filtered;

  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const calendarCells: { date: Date | null; iso: string | null }[] = [];
  for (let i = 0; i < startOffset; i += 1) calendarCells.push({ date: null, iso: null });
  for (let day = 1; day <= lastDay.getDate(); day += 1) {
    const date = new Date(year, month, day);
    calendarCells.push({ date, iso: formatDateISO(date) });
  }

  const activitiesByDate: Record<string, Actividad[]> = {};
  for (const actividad of filtered) {
    const date = actividad.fecha.slice(0, 10);
    if (!activitiesByDate[date]) activitiesByDate[date] = [];
    activitiesByDate[date].push(actividad);
  }

  const todayISO = formatDateISO(new Date());
  const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
  const inputStyle = { border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

  function previousMonth() {
    setCalendarDate(new Date(year, month - 1, 1));
    setSelectedDateISO(null);
  }

  function nextMonth() {
    setCalendarDate(new Date(year, month + 1, 1));
    setSelectedDateISO(null);
  }

  function goToday() {
    const today = new Date();
    setCalendarDate(today);
    setSelectedDateISO(formatDateISO(today));
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Actividades y talleres</h2>
          <p className="text-sm" style={{ color: '#64748B' }}>Gestión de actividades y participación</p>
        </div>
        <button onClick={openNewForm}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all"
          style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
          <Plus size={14} />Nueva actividad
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1" style={cardStyle}>
          <Search size={16} style={{ color: '#64748B' }} />
          <input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar actividad..." className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} />
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={cardStyle}>
          <select value={filterCentro} onChange={(event) => setFilterCentro(event.target.value)} className="bg-transparent text-sm outline-none cursor-pointer" style={{ color: '#0F172A' }}>
            <option value="">Todos los centros</option>
            {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12"><Clock size={24} className="mx-auto mb-2 animate-spin" style={{ color: '#0369A1' }} /></div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.4fr)] gap-6">
          <div className="rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</h3>
              <div className="flex items-center gap-1">
                <button onClick={previousMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }} aria-label="Mes anterior"><ChevronLeft size={16} /></button>
                <button onClick={goToday} className="px-2 py-1 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Hoy</button>
                <button onClick={nextMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }} aria-label="Mes siguiente"><ChevronRight size={16} /></button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 mb-2">
              {DAY_NAMES.map((day) => <div key={day} className="text-center text-xs font-semibold py-1" style={{ color: '#94A3B8' }}>{day}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, index) => {
                if (!cell.date || !cell.iso) return <div key={index} className="aspect-square" />;
                const isToday = cell.iso === todayISO;
                const isSelected = cell.iso === selectedDateISO;
                const dayActivities = activitiesByDate[cell.iso] ?? [];
                return (
                  <button key={index} type="button" onClick={() => setSelectedDateISO(isSelected ? null : cell.iso)}
                    className="aspect-square rounded-lg flex flex-col items-center justify-center text-xs relative cursor-pointer transition-colors"
                    style={{
                      backgroundColor: isSelected ? '#0369A1' : isToday ? '#EFF6FF' : '#F8FAFC',
                      color: isSelected ? '#FFFFFF' : isToday ? '#0369A1' : '#475569',
                      border: isSelected ? '1px solid #0369A1' : isToday ? '1px solid #BFDBFE' : '1px solid transparent',
                      boxShadow: isSelected ? '0 2px 6px rgba(3,105,161,0.35)' : 'none',
                    }}
                    title={dayActivities.length > 0 ? `${dayActivities.length} actividad(es)` : ''}>
                    <span className="font-medium">{cell.date.getDate()}</span>
                    {dayActivities.length > 0 && <span className="absolute bottom-1 w-2 h-2 rounded-full" style={{ backgroundColor: isSelected ? '#FFFFFF' : '#16A34A' }} />}
                    {dayActivities.length > 1 && <span className="absolute top-0.5 right-1 text-[8px] font-bold" style={{ color: isSelected ? '#FFFFFF' : '#94A3B8' }}>{dayActivities.length}</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 mt-4 pt-3" style={{ borderTop: '1px solid #F1F5F9' }}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#16A34A' }} />
              <span className="text-xs" style={{ color: '#64748B' }}>Hay actividades</span>
            </div>
          </div>

          <div className="rounded-2xl p-5" style={cardStyle}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>{selectedDateISO ? 'Actividades del día' : 'Listado de actividades'}</h3>
                {selectedDateISO && <button type="button" onClick={() => setSelectedDateISO(null)} className="text-xs font-semibold px-2 py-1 rounded-md cursor-pointer" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}>{new Date(`${selectedDateISO}T00:00:00`).toLocaleDateString('es-ES')}</button>}
              </div>
              <span className="text-xs flex-shrink-0" style={{ color: '#94A3B8' }}>{displayed.length} actividad(es)</span>
            </div>
            {displayed.length === 0 ? (
              <div className="text-center py-12"><Calendar size={32} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm font-medium" style={{ color: '#475569' }}>{selectedDateISO ? 'No hay actividades este día' : 'No hay actividades'}</p></div>
            ) : (
              <div className="space-y-3 max-h-[560px] overflow-y-auto">
                {displayed.map((actividad) => {
                  const typeConfig = TIPO_CONFIG[actividad.tipo] ?? TIPO_CONFIG.otra;
                  const centro = centros.find((item) => item.id === actividad.centro_id);
                  return (
                    <div key={actividad.id} className="rounded-xl p-4" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                      <div className="flex items-start justify-between mb-3">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-md" style={{ backgroundColor: typeConfig.bg, color: typeConfig.color }}>{typeConfig.label}</span>
                        <div className="flex items-center gap-1">
                          <button onClick={() => openEditForm(actividad)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-blue-50" style={{ color: '#0369A1' }} aria-label="Editar actividad"><Pencil size={13} /></button>
                          {isAdmin && <button onClick={() => handleDelete(actividad.id)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-red-50" style={{ color: '#DC2626' }} aria-label="Eliminar actividad"><Trash2 size={13} /></button>}
                        </div>
                      </div>
                      <p className="font-semibold text-sm mb-1" style={{ color: '#0F172A' }}>{actividad.titulo}</p>
                      {actividad.descripcion && <p className="text-xs mb-2" style={{ color: '#64748B' }}>{actividad.descripcion}</p>}
                      <div className="flex flex-wrap gap-2 text-xs" style={{ color: '#94A3B8' }}>
                        <span className="flex items-center gap-1"><Calendar size={11} />{actividad.fecha}{actividad.hora_inicio ? ` ${actividad.hora_inicio}${actividad.hora_fin ? `–${actividad.hora_fin}` : ''}` : ''}</span>
                        {centro && <span>{centro.nombre}</span>}
                        {actividad.responsable_nombre && <span>· {actividad.responsable_nombre}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 max-h-[90vh] overflow-y-auto" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingActividad ? 'Editar actividad' : 'Nueva actividad'}</h3>
              <button onClick={() => setShowForm(false)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }} aria-label="Cerrar"><X size={14} /></button>
            </div>
            <div className="space-y-4">
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Título *</label><input type="text" value={form.titulo} onChange={(event) => setForm({ ...form, titulo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} autoFocus /></div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Tipo</label>
                <select value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={inputStyle}>
                  {Object.entries(TIPO_CONFIG).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
                </select></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Fecha</label><input type="date" value={form.fecha} onChange={(event) => setForm({ ...form, fecha: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Centro</label>
                  <select value={form.centro_id ?? ''} onChange={(event) => setForm({ ...form, centro_id: event.target.value || null })} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={inputStyle}>
                    <option value="">Sin centro</option>
                    {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}</option>)}
                  </select></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora inicio</label><input type="time" value={form.hora_inicio} onChange={(event) => setForm({ ...form, hora_inicio: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora fin</label><input type="time" value={form.hora_fin} onChange={(event) => setForm({ ...form, hora_fin: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
              </div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Responsable</label><input type="text" value={form.responsable_nombre} onChange={(event) => setForm({ ...form, responsable_nombre: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Descripción</label><textarea value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} rows={3} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} /></div>
              {error && <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>}
              <div className="flex gap-2">
                <button onClick={handleSave} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>{saving ? 'Guardando...' : editingActividad ? 'Guardar cambios' : 'Guardar'}</button>
                <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
