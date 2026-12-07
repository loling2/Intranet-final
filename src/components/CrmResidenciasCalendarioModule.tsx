import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, ChevronLeft, ChevronRight, Clock, Plus, StickyNote, Trash2, User, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { SeguimientoResidenteOption } from './CrmResidenciasSeguimientoModule';

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function formatISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface Observacion {
  id: string;
  residente_id: string;
  seccion: string | null;
  fecha: string;
  texto: string;
  autor_area: string | null;
  created_at: string;
}

interface Props {
  residentes: SeguimientoResidenteOption[];
  canEdit: boolean;
}

export default function CrmResidenciasCalendarioModule({ residentes, canEdit }: Props) {
  const [observaciones, setObservaciones] = useState<Observacion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(formatISO(new Date()));
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formFecha, setFormFecha] = useState('');
  const [formResidenteId, setFormResidenteId] = useState('');
  const [formTexto, setFormTexto] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const residentMap = useMemo(() => new Map(residentes.map((resident) => [resident.id, resident])), [residentes]);

  const loadObservaciones = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase
      .from('crm_residencias_observaciones')
      .select('id, residente_id, seccion, fecha, texto, autor_area, created_at')
      .order('fecha', { ascending: false });
    if (queryError) {
      console.error('CRM-Residencias calendario load failed', queryError);
      setError('No se pudieron cargar las notas del calendario.');
      setObservaciones([]);
    } else {
      setObservaciones((data ?? []) as Observacion[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadObservaciones(); }, [loadObservaciones]);

  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();
  const todayISO = formatISO(new Date());

  const cells: { iso: string | null }[] = [];
  for (let i = 0; i < startOffset; i++) cells.push({ iso: null });
  for (let day = 1; day <= daysInMonth; day++) cells.push({ iso: formatISO(new Date(year, month, day)) });

  const countByDate: Record<string, number> = {};
  for (const observation of observaciones) {
    const key = (observation.fecha ?? '').slice(0, 10);
    if (key) countByDate[key] = (countByDate[key] ?? 0) + 1;
  }
  const dayNotes = observaciones.filter((observation) => (observation.fecha ?? '').slice(0, 10) === selectedDate);

  const prevMonth = () => setCalendarDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCalendarDate(new Date(year, month + 1, 1));
  const goToday = () => { setCalendarDate(new Date()); setSelectedDate(todayISO); };

  const openNewNote = (iso?: string) => {
    setEditingId(null);
    setFormFecha(iso ?? selectedDate);
    setFormResidenteId('');
    setFormTexto('');
    setFormError('');
    setShowForm(true);
  };

  const openEditNote = (observation: Observacion) => {
    setEditingId(observation.id);
    setFormFecha((observation.fecha ?? '').slice(0, 10));
    setFormResidenteId(observation.residente_id);
    setFormTexto(observation.texto ?? '');
    setFormError('');
    setShowForm(true);
  };

  const saveNote = async () => {
    if (!formFecha) { setFormError('Selecciona una fecha.'); return; }
    if (!formResidenteId) { setFormError('Selecciona un residente.'); return; }
    if (!formTexto.trim()) { setFormError('Escribe el contenido de la nota.'); return; }
    setSaving(true);
    setFormError('');
    const payload = {
      residente_id: formResidenteId,
      seccion: 'general',
      fecha: new Date(`${formFecha}T12:00:00`).toISOString(),
      texto: formTexto.trim(),
    };
    const result = editingId
      ? await supabase.from('crm_residencias_observaciones').update(payload).eq('id', editingId)
      : await supabase.from('crm_residencias_observaciones').insert(payload);
    if (result.error) {
      console.error('CRM-Residencias calendario nota save failed', result.error);
      setFormError('No se pudo guardar la nota. Revisa tus permisos e inténtalo de nuevo.');
    } else {
      setShowForm(false);
      await loadObservaciones();
    }
    setSaving(false);
  };

  const removeNote = async (observation: Observacion) => {
    if (!window.confirm('¿Quieres eliminar esta nota?')) return;
    const { error: deleteError } = await supabase.from('crm_residencias_observaciones').delete().eq('id', observation.id);
    if (deleteError) {
      console.error('CRM-Residencias calendario nota delete failed', deleteError);
      setError('No se pudo eliminar la nota.');
    } else {
      await loadObservaciones();
    }
  };

  const residentName = (id: string) => {
    const resident = residentMap.get(id);
    return resident ? `${resident.nombre} ${resident.apellidos}`.trim() : 'Residente';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Calendario y notas</h2>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>Notas de los residentes organizadas por día.</p>
        </div>
        {canEdit && <button type="button" onClick={() => openNewNote()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nueva nota</button>}
      </div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</h3>
            <div className="flex items-center gap-1">
              <button type="button" onClick={prevMonth} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Mes anterior"><ChevronLeft size={16} style={{ color: '#475569' }} /></button>
              <button type="button" onClick={goToday} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Hoy</button>
              <button type="button" onClick={nextMonth} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Mes siguiente"><ChevronRight size={16} style={{ color: '#475569' }} /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-1">{DAY_NAMES.map((day) => <div key={day} className="text-center text-[11px] font-semibold py-1" style={{ color: '#94A3B8' }}>{day}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, index) => cell.iso ? (
              <button
                key={cell.iso}
                type="button"
                onClick={() => setSelectedDate(cell.iso as string)}
                className="relative rounded-lg py-2 text-xs cursor-pointer transition-all"
                style={{
                  backgroundColor: selectedDate === cell.iso ? '#047857' : todayISO === cell.iso ? '#D1FAE5' : '#F8FAFC',
                  color: selectedDate === cell.iso ? '#FFFFFF' : '#334155',
                  border: '1px solid ' + (selectedDate === cell.iso ? '#047857' : '#E2E8F0'),
                }}
              >
                {Number(cell.iso.slice(-2))}
                {(countByDate[cell.iso] ?? 0) > 0 && (
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: selectedDate === cell.iso ? '#FFFFFF' : '#047857' }} />
                )}
              </button>
            ) : <div key={`empty-${index}`} />)}
          </div>
          <p className="text-[11px] mt-3" style={{ color: '#94A3B8' }}>Los puntos verdes indican días con notas.</p>
        </div>

        <div className="lg:col-span-2 rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>
              {new Date(`${selectedDate}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}
            </h3>
            {canEdit && <button type="button" onClick={() => openNewNote(selectedDate)} className="p-1.5 rounded-lg cursor-pointer hover:bg-emerald-50" title="Añadir nota este día"><Plus size={15} style={{ color: '#047857' }} /></button>}
          </div>
          {loading ? <div className="py-8 text-center"><Clock size={20} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-xs" style={{ color: '#64748B' }}>Cargando...</p></div>
            : dayNotes.length === 0 ? <div className="py-8 text-center"><StickyNote size={26} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} /><p className="text-xs" style={{ color: '#94A3B8' }}>No hay notas este día.</p></div>
            : (
              <div className="space-y-2">
                {dayNotes.map((observation) => (
                  <div key={observation.id} className="rounded-lg p-3" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: '#047857' }}><User size={11} />{residentName(observation.residente_id)}</span>
                      <div className="flex items-center gap-0.5">
                        {canEdit && <button type="button" onClick={() => openEditNote(observation)} className="p-1 rounded cursor-pointer hover:bg-slate-200/60" title="Editar"><Calendar size={11} style={{ color: '#0369A1' }} /></button>}
                        {canEdit && <button type="button" onClick={() => removeNote(observation)} className="p-1 rounded cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={11} style={{ color: '#DC2626' }} /></button>}
                      </div>
                    </div>
                    <p className="text-xs mt-1.5 whitespace-pre-wrap" style={{ color: '#334155', lineHeight: 1.5 }}>{observation.texto}</p>
                    {observation.autor_area && <p className="text-[10px] mt-1.5" style={{ color: '#94A3B8' }}>{observation.autor_area}</p>}
                  </div>
                ))}
              </div>
            )}
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingId ? 'Editar nota' : 'Nueva nota'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>La nota quedará asociada al residente y al día.</p></div>
              <button type="button" onClick={() => setShowForm(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button>
            </div>
            <div className="space-y-4">
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Fecha</span><input type="date" value={formFecha} onChange={(event) => setFormFecha(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} /></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Residente *</span><select value={formResidenteId} onChange={(event) => setFormResidenteId(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }}><option value="">Selecciona un residente</option>{residentes.map((resident) => <option key={resident.id} value={resident.id}>{resident.nombre} {resident.apellidos}</option>)}</select></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Nota *</span><textarea rows={5} value={formTexto} onChange={(event) => setFormTexto(event.target.value)} placeholder="Escribe la nota..." className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} /></label>
            </div>
            {formError && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{formError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button type="button" onClick={saveNote} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><StickyNote size={14} />{saving ? 'Guardando...' : 'Guardar nota'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
