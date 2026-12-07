import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Clock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../supabaseClient';

interface Acta {
  id: string;
  titulo: string;
  fecha: string;
  tipo: string | null;
  contenido: string | null;
  acuerdos: string | null;
  participantes: string | null;
  autor: string | null;
  created_at: string;
}

const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
const inputStyle = { border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

interface FormState {
  titulo: string;
  fecha: string;
  tipo: string;
  contenido: string;
  acuerdos: string;
  participantes: string;
  autor: string;
}

function emptyForm(): FormState {
  return { titulo: '', fecha: new Date().toISOString().slice(0, 10), tipo: '', contenido: '', acuerdos: '', participantes: '', autor: '' };
}

export default function CrmResidenciasActasModule({ canCreate, canEdit, canDelete }: { canCreate: boolean; canEdit: boolean; canDelete: boolean }) {
  const [actas, setActas] = useState<Acta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);

  const loadActas = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase.from('crm_residencias_actas').select('*').order('fecha', { ascending: false }).order('created_at', { ascending: false });
    if (queryError) {
      console.error('CRM-Residencias actas load failed', queryError);
      setError('No se pudieron cargar las actas.');
      setActas([]);
    } else {
      setActas((data ?? []) as Acta[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadActas(); }, [loadActas]);

  const filtered = useMemo(() => actas.filter((acta) => {
    if (!search.trim()) return true;
    const value = search.trim().toLowerCase();
    return `${acta.titulo} ${acta.tipo ?? ''} ${acta.participantes ?? ''} ${acta.contenido ?? ''}`.toLowerCase().includes(value);
  }), [actas, search]);

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setShowForm(true);
  };

  const openEdit = (acta: Acta) => {
    setEditingId(acta.id);
    setForm({
      titulo: acta.titulo,
      fecha: acta.fecha,
      tipo: acta.tipo ?? '',
      contenido: acta.contenido ?? '',
      acuerdos: acta.acuerdos ?? '',
      participantes: acta.participantes ?? '',
      autor: acta.autor ?? '',
    });
    setError('');
    setShowForm(true);
  };

  const save = async () => {
    if (!form.titulo.trim()) { setError('El título es obligatorio.'); return; }
    if (!form.fecha) { setError('La fecha es obligatoria.'); return; }
    setSaving(true);
    setError('');
    const payload = {
      titulo: form.titulo.trim(),
      fecha: form.fecha,
      tipo: form.tipo.trim() || null,
      contenido: form.contenido.trim() || null,
      acuerdos: form.acuerdos.trim() || null,
      participantes: form.participantes.trim() || null,
      autor: form.autor.trim() || null,
    };
    const result = editingId
      ? await supabase.from('crm_residencias_actas').update(payload).eq('id', editingId)
      : await supabase.from('crm_residencias_actas').insert(payload);
    if (result.error) {
      console.error('CRM-Residencias acta save failed', result.error);
      setError('No se pudo guardar el acta.');
    } else {
      setShowForm(false);
      await loadActas();
    }
    setSaving(false);
  };

  const remove = async (acta: Acta) => {
    if (!window.confirm(`¿Quieres eliminar el acta «${acta.titulo}»?`)) return;
    const { error: deleteError } = await supabase.from('crm_residencias_actas').delete().eq('id', acta.id);
    if (deleteError) {
      console.error('CRM-Residencias acta delete failed', deleteError);
      setError('No se pudo eliminar el acta.');
    } else {
      await loadActas();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Actas</h2>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>Actas de reuniones y acuerdos del centro.</p>
        </div>
        {canCreate && <button type="button" onClick={openNew} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nueva acta</button>}
      </div>

      <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={cardStyle}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por título, tipo o contenido..." className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} /></div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}

      {loading ? <div className="py-12 text-center"><Clock size={22} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando...</p></div> : filtered.length === 0 ? <div className="rounded-xl p-10 text-center" style={cardStyle}><Calendar size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm font-medium" style={{ color: '#475569' }}>No hay actas registradas.</p></div> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((acta) => (
            <article key={acta.id} className="rounded-xl p-5" style={cardStyle}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-flex px-2 py-1 rounded-md text-[11px] font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#166534' }}>{acta.tipo || 'Acta'}</span>
                  <h3 className="text-sm font-bold mt-2" style={{ color: '#0F172A' }}>{acta.titulo}</h3>
                  <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>{new Date(`${acta.fecha}T00:00:00`).toLocaleDateString('es-ES', { dateStyle: 'long' })}</p>
                </div>
                <div className="flex items-center gap-1">
                  {canEdit && <button type="button" onClick={() => openEdit(acta)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={14} style={{ color: '#0369A1' }} /></button>}
                  {canDelete && <button type="button" onClick={() => remove(acta)} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={14} style={{ color: '#DC2626' }} /></button>}
                </div>
              </div>
              {acta.contenido && <p className="text-sm mt-3 whitespace-pre-wrap" style={{ color: '#334155', lineHeight: 1.5 }}>{acta.contenido}</p>}
              {acta.acuerdos && <p className="text-xs mt-2" style={{ color: '#64748B' }}><strong>Acuerdos:</strong> {acta.acuerdos}</p>}
              <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 text-xs" style={{ borderTop: '1px solid #F1F5F9', color: '#64748B' }}>
                {acta.participantes && <span className="truncate max-w-[50%]">{acta.participantes}</span>}
                <span className="flex items-center gap-1 ml-auto"><Calendar size={12} />{new Date(`${acta.fecha}T00:00:00`).toLocaleDateString('es-ES')}</span>
                {acta.autor && <span>{acta.autor}</span>}
              </div>
            </article>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)' }}>
          <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editingId ? 'Editar acta' : 'Nueva acta'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>Acta de reunión con sus acuerdos.</p></div>
              <button type="button" onClick={() => setShowForm(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Título *</span><input value={form.titulo} onChange={(event) => setForm({ ...form, titulo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Reunión mensual de coordinación..." /></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Fecha *</span><input type="date" value={form.fecha} onChange={(event) => setForm({ ...form, fecha: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></label>
              <label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Tipo de reunión</span><input value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Coordinación, familia..." /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Participantes</span><input value={form.participantes} onChange={(event) => setForm({ ...form, participantes: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Nombres o puestos asistentes" /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Contenido</span><textarea rows={5} value={form.contenido} onChange={(event) => setForm({ ...form, contenido: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Acuerdos</span><textarea rows={3} value={form.acuerdos} onChange={(event) => setForm({ ...form, acuerdos: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={inputStyle} /></label>
              <label className="sm:col-span-2"><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Autor</span><input value={form.autor} onChange={(event) => setForm({ ...form, autor: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Quien redacta el acta" /></label>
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
