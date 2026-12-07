import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { supabase } from '../supabaseClient';

export interface SeguimientoResidenteOption {
  id: string;
  nombre: string;
  apellidos: string;
  codigo: string | null;
}

interface SeguimientoRecord {
  id: string;
  residente_id: string | null;
  fecha: string;
  turno: 'mañana' | 'tarde' | 'noche';
  descripcion: string;
  intervenciones: string;
  autor_nombre: string;
  created_at: string;
}

interface Props {
  residentes: SeguimientoResidenteOption[];
  residentId?: string;
  canEdit: boolean;
}

interface FormState {
  fecha: string;
  turno: 'mañana' | 'tarde' | 'noche';
  descripcion: string;
  intervenciones: string;
  residenteId: string;
}

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const TURNOS: { value: FormState['turno']; label: string; color: string; background: string }[] = [
  { value: 'mañana', label: 'Mañana', color: '#B45309', background: '#FFFBEB' },
  { value: 'tarde', label: 'Tarde', color: '#0369A1', background: '#EFF6FF' },
  { value: 'noche', label: 'Noche', color: '#475569', background: '#F1F5F9' },
];

function formatISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function displayDate(iso: string): string {
  return iso.split('-').reverse().join('/');
}

function emptyForm(date: string, residentId = ''): FormState {
  return { fecha: date, turno: 'mañana', descripcion: '', intervenciones: '', residenteId: residentId };
}

export default function CrmResidenciasSeguimientoModule({ residentes, residentId, canEdit }: Props) {
  const today = formatISO(new Date());
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [records, setRecords] = useState<SeguimientoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm(today, residentId));
  const [residentSearch, setResidentSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const residentMap = useMemo(() => new Map(residentes.map((resident) => [resident.id, resident])), [residentes]);
  const currentResident = residentId ? residentMap.get(residentId) : null;
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const todayResidentRecords = residentId
    ? records.filter((record) => record.residente_id === residentId || record.residente_id === null)
    : records;
  const visibleRecords = todayResidentRecords.filter((record) => record.fecha === selectedDate);
  const recordsByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const record of todayResidentRecords) counts[record.fecha] = (counts[record.fecha] ?? 0) + 1;
    return counts;
  }, [todayResidentRecords]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    const query = supabase
      .from('crm_residencias_seguimiento_diario')
      .select('id, residente_id, fecha, turno, descripcion, intervenciones, autor_nombre, created_at')
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false });
    const { data, error: queryError } = await query;
    if (queryError) {
      setRecords([]);
      setError('No se pudieron cargar los seguimientos diarios.');
    } else {
      setRecords((data ?? []) as SeguimientoRecord[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadRecords(); }, [loadRecords]);
  useEffect(() => {
    setForm((current) => ({ ...current, residenteId: residentId ?? current.residenteId }));
  }, [residentId]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const cells: { iso: string | null; day: number | null }[] = [];
    const offset = (firstDay.getDay() + 6) % 7;
    for (let index = 0; index < offset; index += 1) cells.push({ iso: null, day: null });
    for (let day = 1; day <= lastDay.getDate(); day += 1) {
      const date = new Date(year, month, day);
      cells.push({ iso: formatISO(date), day });
    }
    return cells;
  }, [month, year]);

  const openNew = (date = selectedDate) => {
    setEditingId(null);
    setForm(emptyForm(date, residentId ?? ''));
    setResidentSearch('');
    setError('');
    setShowForm(true);
  };

  const openEdit = (record: SeguimientoRecord) => {
    setEditingId(record.id);
    setForm({ fecha: record.fecha, turno: record.turno, descripcion: record.descripcion, intervenciones: record.intervenciones, residenteId: record.residente_id ?? '' });
    setResidentSearch(record.residente_id ? residentMap.get(record.residente_id)?.nombre ?? '' : '');
    setError('');
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.descripcion.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      residente_id: form.residenteId || null,
      fecha: form.fecha,
      turno: form.turno,
      descripcion: form.descripcion.trim(),
      intervenciones: form.intervenciones.trim(),
    };
    const result = editingId
      ? await supabase.from('crm_residencias_seguimiento_diario').update(payload).eq('id', editingId)
      : await supabase.from('crm_residencias_seguimiento_diario').insert(payload);
    if (result.error) {
      console.error('CRM-Residencias daily follow-up save failed', result.error);
      setError('No se pudo guardar el seguimiento.');
    } else {
      setShowForm(false);
      setEditingId(null);
      setSelectedDate(form.fecha);
      setCalendarDate(new Date(`${form.fecha}T12:00:00`));
      await loadRecords();
    }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('¿Quieres eliminar este seguimiento?')) return;
    const { error: deleteError } = await supabase.from('crm_residencias_seguimiento_diario').delete().eq('id', id);
    if (deleteError) {
      setError('No se pudo eliminar el seguimiento.');
    } else {
      await loadRecords();
    }
  };

  const residentResults = residentes.filter((resident) => {
    const search = residentSearch.trim().toLowerCase();
    if (!search) return false;
    return `${resident.nombre} ${resident.apellidos} ${resident.codigo ?? ''}`.toLowerCase().includes(search);
  }).slice(0, 6);

  const selectedFormResident = form.residenteId ? residentMap.get(form.residenteId) : null;
  const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
  const inputStyle = { border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Calendar size={19} style={{ color: '#047857' }} />
            <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Seguimiento diario</h2>
          </div>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>
            {currentResident ? `Consulta la evolución de ${currentResident.nombre} ${currentResident.apellidos}.` : 'Consulta los registros globales y los relacionados con cada residente.'}
          </p>
        </div>
        {canEdit && <button onClick={() => openNew()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo seguimiento</button>}
      </div>

      {error && <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}>{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5">
        <section className="rounded-2xl p-5" style={cardStyle}>
          <div className="flex items-center justify-between mb-4">
            <button onClick={() => setCalendarDate(new Date(year, month - 1, 1))} className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronLeft size={16} /></button>
            <div className="text-center"><p className="font-bold text-sm" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</p><button onClick={() => { setCalendarDate(new Date()); setSelectedDate(today); }} className="text-[11px] font-medium cursor-pointer" style={{ color: '#047857' }}>Ir a hoy</button></div>
            <button onClick={() => setCalendarDate(new Date(year, month + 1, 1))} className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronRight size={16} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-2">{DAY_NAMES.map((day) => <div key={day} className="text-center text-[11px] font-semibold" style={{ color: '#94A3B8' }}>{day}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, index) => {
              if (!cell.iso) return <div key={index} className="aspect-square" />;
              const selected = cell.iso === selectedDate;
              const isToday = cell.iso === today;
              const count = recordsByDate[cell.iso] ?? 0;
              return <button key={cell.iso} onClick={() => setSelectedDate(cell.iso as string)} className="relative aspect-square rounded-lg text-xs font-semibold cursor-pointer transition-colors" style={{ backgroundColor: selected ? '#047857' : isToday ? '#ECFDF5' : 'transparent', color: selected ? '#FFFFFF' : isToday ? '#047857' : '#475569', border: isToday && !selected ? '1px solid #A7F3D0' : '1px solid transparent' }}>{cell.day}{count > 0 && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: selected ? '#FFFFFF' : '#047857' }} />}</button>;
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-4 pt-3" style={{ borderTop: '1px solid #F1F5F9' }}>
            <span className="flex items-center gap-1.5 text-[11px]" style={{ color: '#64748B' }}><span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#047857' }} />Con registros</span>
            <span className="flex items-center gap-1.5 text-[11px]" style={{ color: '#64748B' }}><span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#A7F3D0' }} />Hoy</span>
          </div>
        </section>

        <section className="rounded-2xl p-5" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div><h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>Registros del día</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>{displayDate(selectedDate)}</p></div>
            <span className="px-2 py-1 rounded-md text-xs font-semibold" style={{ backgroundColor: '#ECFDF5', color: '#047857' }}>{visibleRecords.length}</span>
          </div>
          {loading ? <div className="py-8 text-center"><Clock size={20} className="mx-auto animate-spin" style={{ color: '#047857' }} /></div> : visibleRecords.length === 0 ? <div className="py-8 text-center rounded-xl" style={{ backgroundColor: '#F8FAFC' }}><FileText size={25} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} /><p className="text-xs" style={{ color: '#94A3B8' }}>No hay seguimientos para este día.</p></div> : <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">{visibleRecords.map((record) => {
            const linkedResident = record.residente_id ? residentMap.get(record.residente_id) : null;
            const turno = TURNOS.find((item) => item.value === record.turno) ?? TURNOS[0];
            return <article key={record.id} className="rounded-xl p-3" style={{ border: '1px solid #E2E8F0' }}><div className="flex items-start justify-between gap-2 mb-2"><div className="flex flex-wrap items-center gap-1.5"><span className="text-[11px] font-semibold px-2 py-1 rounded-md" style={{ backgroundColor: turno.background, color: turno.color }}>{turno.label}</span><span className="text-[11px] px-2 py-1 rounded-md" style={{ backgroundColor: linkedResident ? '#EFF6FF' : '#F1F5F9', color: linkedResident ? '#0369A1' : '#475569' }}>{linkedResident ? `${linkedResident.nombre} ${linkedResident.apellidos}` : 'Global'}</span></div>{canEdit && <div className="flex items-center gap-1"><button onClick={() => openEdit(record)} className="p-1 rounded-md cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={13} style={{ color: '#0369A1' }} /></button><button onClick={() => handleDelete(record.id)} className="p-1 rounded-md cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={13} style={{ color: '#DC2626' }} /></button></div>}</div><p className="text-sm whitespace-pre-wrap" style={{ color: '#1E293B', lineHeight: 1.5 }}>{record.descripcion}</p>{record.intervenciones && <div className="mt-2 pt-2" style={{ borderTop: '1px solid #F1F5F9' }}><p className="text-[11px] font-semibold" style={{ color: '#64748B' }}>Intervenciones</p><p className="text-xs mt-0.5 whitespace-pre-wrap" style={{ color: '#475569' }}>{record.intervenciones}</p></div>}<p className="text-[11px] mt-2" style={{ color: '#94A3B8' }}>Registrado por {record.autor_nombre || 'usuario del sistema'}</p></article>;
          })}</div>}
        </section>
      </div>

      {showForm && <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)' }}><div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-5"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingId ? 'Editar seguimiento' : 'Nuevo seguimiento diario'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>{currentResident ? `${currentResident.nombre} ${currentResident.apellidos}` : 'Puedes dejarlo global o relacionarlo con un residente.'}</p></div><button onClick={() => setShowForm(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><div className="space-y-4"><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Fecha</span><input type="date" value={form.fecha} onChange={(event) => setForm({ ...form, fecha: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Turno</span><select value={form.turno} onChange={(event) => setForm({ ...form, turno: event.target.value as FormState['turno'] })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle}>{TURNOS.map((turno) => <option key={turno.value} value={turno.value}>{turno.label}</option>)}</select></label></div>{!residentId && <div className="relative"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Residente relacionado <span className="font-normal" style={{ color: '#94A3B8' }}>(opcional)</span></span>{selectedFormResident ? <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}><span className="flex items-center gap-2 text-sm" style={{ color: '#0369A1' }}><User size={14} />{selectedFormResident.nombre} {selectedFormResident.apellidos}</span><button type="button" onClick={() => { setForm({ ...form, residenteId: '' }); setResidentSearch(''); }} className="cursor-pointer"><X size={14} style={{ color: '#0369A1' }} /></button></div> : <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={inputStyle}><Search size={15} style={{ color: '#64748B' }} /><input autoComplete="off" value={residentSearch} onChange={(event) => setResidentSearch(event.target.value)} placeholder="Buscar por nombre o código..." className="flex-1 bg-transparent outline-none text-sm" /></div>}{residentSearch && !selectedFormResident && residentResults.length > 0 && <div className="absolute z-10 left-0 right-0 top-full mt-1 rounded-lg p-1 shadow-lg" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>{residentResults.map((resident) => <button key={resident.id} type="button" onClick={() => { setForm({ ...form, residenteId: resident.id }); setResidentSearch(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-left cursor-pointer hover:bg-emerald-50"><User size={14} style={{ color: '#047857' }} /><span className="text-sm" style={{ color: '#0F172A' }}>{resident.nombre} {resident.apellidos}</span><span className="text-xs ml-auto" style={{ color: '#94A3B8' }}>{resident.codigo ?? ''}</span></button>)}</div>}{residentSearch && !selectedFormResident && residentResults.length === 0 && <p className="text-xs mt-1" style={{ color: '#94A3B8' }}>No hay residentes que coincidan.</p>}</div>}{residentId && <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', color: '#0369A1' }}><User size={14} />Este seguimiento quedará en la ficha del residente.</div>}<label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Descripción *</span><textarea rows={4} value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} placeholder="Describe la evolución, situación u observaciones del día..." /></label><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Intervenciones realizadas</span><textarea rows={3} value={form.intervenciones} onChange={(event) => setForm({ ...form, intervenciones: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} placeholder="Actuaciones, medidas o comunicaciones realizadas..." /></label>{error && <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>}<div className="flex justify-end gap-2 pt-1"><button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />{saving ? 'Guardando...' : 'Guardar seguimiento'}</button></div></div></div></div>}
    </div>
  );
}
