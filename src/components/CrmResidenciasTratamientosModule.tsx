import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Clock, Pencil, Pill, Plus, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { SeguimientoResidenteOption } from './CrmResidenciasSeguimientoModule';

interface Tratamiento {
  id: string;
  residente_id: string;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  descripcion: string | null;
  principio_activo: string | null;
  via_administracion: string | null;
  pauta_especial: string | null;
  activo: boolean | null;
}

const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
const inputStyle = { border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

interface FormState {
  residenteId: string;
  fechaInicio: string;
  descripcion: string;
  principioActivo: string;
  via: string;
  pauta: string;
  activo: boolean;
}

function localDateTime(): string {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function emptyForm(): FormState {
  return { residenteId: '', fechaInicio: localDateTime(), descripcion: '', principioActivo: '', via: '', pauta: '', activo: true };
}

export default function CrmResidenciasTratamientosModule({ residentes, canCreate, canEdit }: { residentes: SeguimientoResidenteOption[]; canCreate: boolean; canEdit: boolean }) {
  const [tratamientos, setTratamientos] = useState<Tratamiento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [soloActivos, setSoloActivos] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);

  const residentMap = useMemo(() => new Map(residentes.map((resident) => [resident.id, resident])), [residentes]);

  const loadTratamientos = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase
      .from('crm_residencias_tratamientos')
      .select('id, residente_id, fecha_inicio, fecha_fin, descripcion, principio_activo, via_administracion, pauta_especial, activo')
      .order('fecha_inicio', { ascending: false });
    if (queryError) {
      console.error('CRM-Residencias tratamientos load failed', queryError);
      setError('No se pudieron cargar los tratamientos.');
      setTratamientos([]);
    } else {
      setTratamientos((data ?? []) as Tratamiento[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadTratamientos(); }, [loadTratamientos]);

  const filtered = useMemo(() => tratamientos.filter((treatment) => {
    if (soloActivos && !treatment.activo) return false;
    if (!search.trim()) return true;
    const value = search.trim().toLowerCase();
    const resident = residentMap.get(treatment.residente_id);
    const residentName = resident ? `${resident.nombre} ${resident.apellidos}` : '';
    return `${residentName} ${treatment.descripcion ?? ''} ${treatment.principio_activo ?? ''} ${treatment.pauta_especial ?? ''}`.toLowerCase().includes(value);
  }), [tratamientos, search, soloActivos, residentMap]);

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setShowForm(true);
  };

  const openEdit = (treatment: Tratamiento) => {
    setEditingId(treatment.id);
    setForm({
      residenteId: treatment.residente_id,
      fechaInicio: treatment.fecha_inicio ? treatment.fecha_inicio.slice(0, 16) : localDateTime(),
      descripcion: treatment.descripcion ?? '',
      principioActivo: treatment.principio_activo ?? '',
      via: treatment.via_administracion ?? '',
      pauta: treatment.pauta_especial ?? '',
      activo: treatment.activo ?? true,
    });
    setError('');
    setShowForm(true);
  };

  const save = async () => {
    if (!form.residenteId) { setError('Selecciona un residente.'); return; }
    if (!form.descripcion.trim()) { setError('Indica el tratamiento o medicamento.'); return; }
    setSaving(true);
    setError('');
    const payload = {
      residente_id: form.residenteId,
      fecha_inicio: form.fechaInicio ? new Date(form.fechaInicio).toISOString() : null,
      descripcion: form.descripcion.trim(),
      principio_activo: form.principioActivo.trim() || null,
      via_administracion: form.via.trim() || null,
      pauta_especial: form.pauta.trim() || null,
      activo: form.activo,
    };
    const result = editingId
      ? await supabase.from('crm_residencias_tratamientos').update(payload).eq('id', editingId)
      : await supabase.from('crm_residencias_tratamientos').insert(payload);
    if (result.error) {
      console.error('CRM-Residencias tratamiento save failed', result.error);
      setError('No se pudo guardar el tratamiento.');
    } else {
      setShowForm(false);
      await loadTratamientos();
    }
    setSaving(false);
  };

  const remove = async (treatment: Tratamiento) => {
    if (!window.confirm('¿Quieres eliminar este tratamiento?')) return;
    const { error: deleteError } = await supabase.from('crm_residencias_tratamientos').delete().eq('id', treatment.id);
    if (deleteError) {
      console.error('CRM-Residencias tratamiento delete failed', deleteError);
      setError('No se pudo eliminar el tratamiento.');
    } else {
      await loadTratamientos();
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
          <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Tratamientos</h2>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>Medicación y tratamientos activos de los residentes.</p>
        </div>
        {canCreate && <button type="button" onClick={openNew} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo tratamiento</button>}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1" style={cardStyle}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por residente o medicamento..." className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} /></div>
        <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm cursor-pointer" style={cardStyle}><input type="checkbox" checked={soloActivos} onChange={(event) => setSoloActivos(event.target.checked)} /><span style={{ color: '#334155' }}>Solo activos</span></label>
      </div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}

      {loading ? <div className="py-12 text-center"><Clock size={22} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando...</p></div> : filtered.length === 0 ? <div className="rounded-xl p-10 text-center" style={cardStyle}><Pill size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm font-medium" style={{ color: '#475569' }}>No hay tratamientos registrados.</p></div> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((treatment) => (
            <article key={treatment.id} className="rounded-xl p-5" style={cardStyle}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-flex px-2 py-1 rounded-md text-[11px] font-semibold" style={{ backgroundColor: treatment.activo ? '#F0FDF4' : '#F1F5F9', color: treatment.activo ? '#166534' : '#475569' }}>{treatment.activo ? 'Activo' : 'Finalizado'}</span>
                  <h3 className="text-sm font-bold mt-2" style={{ color: '#0F172A' }}>{residentName(treatment.residente_id)}</h3>
                  <p className="text-sm mt-1" style={{ color: '#334155' }}>{treatment.descripcion}</p>
                </div>
                <div className="flex items-center gap-1">
                  {canEdit && <button type="button" onClick={() => openEdit(treatment)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={14} style={{ color: '#0369A1' }} /></button>}
                  {canEdit && <button type="button" onClick={() => remove(treatment)} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={14} style={{ color: '#DC2626' }} /></button>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 mt-3 pt-3 text-xs" style={{ borderTop: '1px solid #F1F5F9', color: '#64748B' }}>
                {treatment.principio_activo && <span>{treatment.principio_activo}</span>}
                {treatment.via_administracion && <span>· {treatment.via_administracion}</span>}
                {treatment.pauta_especial && <span>· {treatment.pauta_especial}</span>}
                <span className="flex items-center gap-1 ml-auto"><Calendar size={12} />{treatment.fecha_inicio ? new Date(treatment.fecha_inicio).toLocaleDateString('es-ES') : 'Sin fecha'}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)' }}>
          <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingId ? 'Editar tratamiento' : 'Nuevo tratamiento'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>El tratamiento quedará dentro del expediente del residente.</p></div>
              <button type="button" onClick={() => setShowForm(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Residente *</span><select value={form.residenteId} onChange={(event) => setForm({ ...form, residenteId: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle}><option value="">Selecciona un residente</option>{residentes.map((resident) => <option key={resident.id} value={resident.id}>{resident.nombre} {resident.apellidos}</option>)}</select></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Inicio</span><input type="datetime-local" value={form.fechaInicio} onChange={(event) => setForm({ ...form, fechaInicio: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Tratamiento o medicamento *</span><input value={form.descripcion} onChange={(event) => setForm({ ...form, descripcion: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Principio activo</span><input value={form.principioActivo} onChange={(event) => setForm({ ...form, principioActivo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Vía de administración</span><input value={form.via} onChange={(event) => setForm({ ...form, via: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Oral, tópica..." /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Pauta y horarios</span><input value={form.pauta} onChange={(event) => setForm({ ...form, pauta: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="1-0-1-0, con comidas..." /></label>
              <label className="flex items-center gap-2 rounded-lg px-3 py-3 cursor-pointer" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}><input type="checkbox" checked={form.activo} onChange={(event) => setForm({ ...form, activo: event.target.checked })} /><span className="text-sm" style={{ color: '#334155' }}>Tratamiento activo</span></label>
            </div>
            {error && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{error}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button type="button" onClick={save} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />{saving ? 'Guardando...' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
