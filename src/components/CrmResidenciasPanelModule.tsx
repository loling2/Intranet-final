import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Clock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { SeguimientoResidenteOption } from './CrmResidenciasSeguimientoModule';

type ModuleMode = 'incidencias' | 'actividades';

type PanelRecord = {
  id: string;
  residente_id: string;
  fecha: string;
  tipo?: string;
  gravedad?: string | null;
  descripcion: string;
  actuaciones?: string | null;
  estado: string | null;
  fecha_cierre?: string | null;
  observaciones?: string | null;
  area?: string;
  tipo_actividad?: string;
};

type FormState = {
  residenteId: string;
  fecha: string;
  tipo: string;
  gravedad: string;
  descripcion: string;
  actuaciones: string;
  estado: string;
  area: string;
  tipoActividad: string;
  observaciones: string;
};

interface Props {
  mode: ModuleMode;
  residentes: SeguimientoResidenteOption[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
const inputStyle = { border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

function localDateTime(): string {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function emptyForm(): FormState {
  return { residenteId: '', fecha: localDateTime(), tipo: '', gravedad: 'media', descripcion: '', actuaciones: '', estado: 'abierta', area: 'general', tipoActividad: '', observaciones: '' };
}

export default function CrmResidenciasPanelModule({ mode, residentes, canCreate, canEdit, canDelete }: Props) {
  const [records, setRecords] = useState<PanelRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filterEstado, setFilterEstado] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);

  const residentMap = useMemo(() => new Map(residentes.map((resident) => [resident.id, resident])), [residentes]);
  const title = mode === 'incidencias' ? 'Incidencias' : 'Actividades';
  const description = mode === 'incidencias' ? 'Incidencias registradas en los expedientes residenciales.' : 'Actividades y actuaciones realizadas con los residentes.';

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    const fields = mode === 'incidencias'
      ? 'id, residente_id, fecha, tipo, gravedad, descripcion, actuaciones, estado, fecha_cierre, observaciones'
      : 'id, residente_id, fecha, area, tipo_actividad, descripcion, estado, observaciones';
    const { data, error: queryError } = await supabase.from(`crm_residencias_${mode}`).select(fields).order('fecha', { ascending: false });
    if (queryError) {
      console.error(`CRM-Residencias ${mode} load failed`, queryError);
      setRecords([]);
      setError(`No se pudieron cargar las ${mode}.`);
    } else {
      setRecords((data ?? []) as PanelRecord[]);
    }
    setLoading(false);
  }, [mode]);

  useEffect(() => { loadRecords(); }, [loadRecords]);

  const filtered = records.filter((record) => {
    if (filterEstado && record.estado !== filterEstado) return false;
    if (!search.trim()) return true;
    const resident = residentMap.get(record.residente_id);
    const residentName = resident ? `${resident.nombre} ${resident.apellidos}` : '';
    const content = mode === 'incidencias'
      ? `${record.tipo ?? ''} ${record.descripcion} ${record.actuaciones ?? ''}`
      : `${record.tipo_actividad ?? ''} ${record.descripcion} ${record.area ?? ''}`;
    return `${residentName} ${content}`.toLowerCase().includes(search.trim().toLowerCase());
  });

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setShowForm(true);
  };

  const openEdit = (record: PanelRecord) => {
    setEditingId(record.id);
    setForm({
      residenteId: record.residente_id,
      fecha: record.fecha ? record.fecha.slice(0, 16) : localDateTime(),
      tipo: record.tipo ?? '',
      gravedad: record.gravedad ?? 'media',
      descripcion: record.descripcion,
      actuaciones: record.actuaciones ?? '',
      estado: record.estado ?? (mode === 'incidencias' ? 'abierta' : 'planificada'),
      area: record.area ?? 'general',
      tipoActividad: record.tipo_actividad ?? '',
      observaciones: record.observaciones ?? '',
    });
    setError('');
    setShowForm(true);
  };

  const save = async () => {
    if (!form.residenteId) { setError('Selecciona un residente.'); return; }
    if (!form.descripcion.trim()) { setError('La descripción es obligatoria.'); return; }
    if (mode === 'incidencias' && !form.tipo.trim()) { setError('Indica el tipo de incidencia.'); return; }
    if (mode === 'actividades' && !form.tipoActividad.trim()) { setError('Indica el tipo de actividad.'); return; }
    setSaving(true);
    setError('');
    const payload = mode === 'incidencias'
      ? { residente_id: form.residenteId, fecha: new Date(form.fecha).toISOString(), tipo: form.tipo.trim(), gravedad: form.gravedad, descripcion: form.descripcion.trim(), actuaciones: form.actuaciones.trim() || null, estado: form.estado, observaciones: form.observaciones.trim() || null }
      : { residente_id: form.residenteId, fecha: new Date(form.fecha).toISOString(), area: form.area.trim() || 'general', tipo_actividad: form.tipoActividad.trim(), descripcion: form.descripcion.trim(), estado: form.estado, observaciones: form.observaciones.trim() || null };
    const result = editingId
      ? await supabase.from(`crm_residencias_${mode}`).update(payload).eq('id', editingId)
      : await supabase.from(`crm_residencias_${mode}`).insert(payload);
    if (result.error) {
      console.error(`CRM-Residencias ${mode} save failed`, result.error);
      setError(`No se pudo guardar la ${mode === 'incidencias' ? 'incidencia' : 'actividad'}.`);
    } else {
      setShowForm(false);
      await loadRecords();
    }
    setSaving(false);
  };

  const remove = async (record: PanelRecord) => {
    if (!window.confirm(`¿Quieres eliminar esta ${mode === 'incidencias' ? 'incidencia' : 'actividad'}?`)) return;
    const { error: deleteError } = await supabase.from(`crm_residencias_${mode}`).delete().eq('id', record.id);
    if (deleteError) {
      console.error(`CRM-Residencias ${mode} delete failed`, deleteError);
      setError('No se pudo eliminar el registro.');
    } else {
      await loadRecords();
    }
  };

  const residentName = (id: string) => {
    const resident = residentMap.get(id);
    return resident ? `${resident.nombre} ${resident.apellidos}`.trim() : 'Residente no disponible';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>{title}</h2>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>{description}</p>
        </div>
        {canCreate && <button type="button" onClick={openNew} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />{mode === 'incidencias' ? 'Nueva incidencia' : 'Nueva actividad'}</button>}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1" style={cardStyle}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por residente o descripción..." className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} /></div>
        <select value={filterEstado} onChange={(event) => setFilterEstado(event.target.value)} className="px-3 py-2 rounded-xl text-sm outline-none" style={cardStyle}><option value="">Todos los estados</option>{(mode === 'incidencias' ? ['abierta', 'en seguimiento', 'cerrada'] : ['planificada', 'realizada', 'cancelada']).map((status) => <option key={status} value={status}>{status}</option>)}</select>
      </div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}
      {loading ? <div className="py-12 text-center"><Clock size={22} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando...</p></div> : filtered.length === 0 ? <div className="rounded-xl p-10 text-center" style={cardStyle}><Calendar size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm font-medium" style={{ color: '#475569' }}>No hay registros para mostrar.</p></div> : <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{filtered.map((record) => <article key={record.id} className="rounded-xl p-5" style={cardStyle}><div className="flex items-start justify-between gap-3"><div><span className="inline-flex px-2 py-1 rounded-md text-[11px] font-semibold" style={{ backgroundColor: mode === 'incidencias' ? '#FEF2F2' : '#EFF6FF', color: mode === 'incidencias' ? '#B91C1C' : '#0369A1' }}>{mode === 'incidencias' ? record.tipo : record.tipo_actividad}</span><h3 className="text-sm font-bold mt-2" style={{ color: '#0F172A' }}>{residentName(record.residente_id)}</h3></div><div className="flex items-center gap-1">{canEdit && <button type="button" onClick={() => openEdit(record)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={14} style={{ color: '#0369A1' }} /></button>}{canDelete && <button type="button" onClick={() => remove(record)} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={14} style={{ color: '#DC2626' }} /></button>}</div></div><p className="text-sm mt-3 whitespace-pre-wrap" style={{ color: '#334155', lineHeight: 1.5 }}>{record.descripcion}</p>{record.actuaciones && <p className="text-xs mt-2" style={{ color: '#64748B' }}><strong>Actuaciones:</strong> {record.actuaciones}</p>}<div className="flex flex-wrap items-center gap-2 mt-4 pt-3 text-xs" style={{ borderTop: '1px solid #F1F5F9', color: '#64748B' }}><span className="flex items-center gap-1"><Calendar size={12} />{new Date(record.fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>{record.estado && <span className="px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>{record.estado}</span>}{record.gravedad && <span className="px-2 py-1 rounded-md" style={{ backgroundColor: '#FFF7ED', color: '#C2410C' }}>Gravedad {record.gravedad}</span>}</div></article>)}</div>}

      {showForm && <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)' }}><div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-5"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingId ? 'Editar registro' : mode === 'incidencias' ? 'Nueva incidencia' : 'Nueva actividad'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>El registro quedará dentro del expediente del residente.</p></div><button type="button" onClick={() => setShowForm(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Residente *</span><select value={form.residenteId} onChange={(event) => setForm({ ...form, residenteId: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle}><option value="">Selecciona un residente</option>{residentes.map((resident) => <option key={resident.id} value={resident.id}>{resident.nombre} {resident.apellidos}</option>)}</select></label><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Fecha y hora</span><input type="datetime-local" value={form.fecha} onChange={(event) => setForm({ ...form, fecha: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label>{mode === 'incidencias' ? <><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Tipo *</span><input value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Caída, conducta, salud..." /></label><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Gravedad</span><select value={form.gravedad} onChange={(event) => setForm({ ...form, gravedad: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle}><option value="leve">Leve</option><option value="media">Media</option><option value="grave">Grave</option></select></label></> : <><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Tipo de actividad *</span><input value={form.tipoActividad} onChange={(event) => setForm({ ...form, tipoActividad: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Taller, terapia, paseo..." /></label><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Área</span><input value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label></>}<label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Estado</span><select value={form.estado} onChange={(event) => setForm({ ...form, estado: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle}>{(mode === 'incidencias' ? ['abierta', 'en seguimiento', 'cerrada'] : ['planificada', 'realizada', 'cancelada']).map((status) => <option key={status} value={status}>{status}</option>)}</select></label><label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Descripción *</span><textarea rows={4} value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} /></label>{mode === 'incidencias' && <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Actuaciones realizadas</span><textarea rows={3} value={form.actuaciones} onChange={(event) => setForm({ ...form, actuaciones: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} /></label>}<label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Observaciones</span><textarea rows={2} value={form.observaciones} onChange={(event) => setForm({ ...form, observaciones: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} /></label></div>{error && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{error}</p>}<div className="flex justify-end gap-2 mt-6"><button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button type="button" onClick={save} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />{saving ? 'Guardando...' : 'Guardar'}</button></div></div></div>}
    </div>
  );
}
