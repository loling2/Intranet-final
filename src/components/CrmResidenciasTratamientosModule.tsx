import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, CheckSquare, ChevronDown, ChevronRight, Clock, Pencil, Pill, Plus, Printer, Search, Trash2, X } from 'lucide-react';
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

interface Toma {
  tratamiento_id: string;
  fecha: string;
  tomada: boolean;
  motivo: string;
}

interface FormState {
  residenteId: string;
  fechaInicio: string;
  descripcion: string;
  principioActivo: string;
  via: string;
  pauta: string;
  activo: boolean;
}

const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
const inputStyle = { border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

function localDateTime(): string {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function todayKey(): string {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function emptyForm(): FormState {
  return { residenteId: '', fechaInicio: localDateTime(), descripcion: '', principioActivo: '', via: '', pauta: '', activo: true };
}

type Marca = 'si' | 'no' | null;

export default function CrmResidenciasTratamientosModule({ residentes, canCreate, canEdit }: { residentes: SeguimientoResidenteOption[]; canCreate: boolean; canEdit: boolean }) {
  const [tratamientos, setTratamientos] = useState<Tratamiento[]>([]);
  const [tomas, setTomas] = useState<Toma[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [soloActivos, setSoloActivos] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
  const [marcas, setMarcas] = useState<Record<string, Marca>>({});
  const [motivosPendientes, setMotivosPendientes] = useState<Record<string, string>>({});
  const [guardandoTomas, setGuardandoTomas] = useState(false);

  const fechaHoy = todayKey();
  const residentMap = useMemo(() => new Map(residentes.map((resident) => [resident.id, resident])), [residentes]);

  const loadTratamientos = useCallback(async () => {
    setLoading(true);
    setError('');
    const [tratamientosResult, tomasResult] = await Promise.all([
      supabase
        .from('crm_residencias_tratamientos')
        .select('id, residente_id, fecha_inicio, fecha_fin, descripcion, principio_activo, via_administracion, pauta_especial, activo')
        .order('fecha_inicio', { ascending: false }),
      supabase
        .from('crm_residencias_tratamiento_tomas')
        .select('tratamiento_id, fecha, tomada, motivo')
        .eq('fecha', todayKey()),
    ]);
    if (tratamientosResult.error) {
      console.error('CRM-Residencias tratamientos load failed', tratamientosResult.error);
      setError('No se pudieron cargar los tratamientos.');
      setTratamientos([]);
    } else {
      setTratamientos((tratamientosResult.data ?? []) as Tratamiento[]);
    }
    if (tomasResult.error) {
      console.error('CRM-Residencias tomas load failed', tomasResult.error);
      setTomas([]);
    } else {
      setTomas((tomasResult.data ?? []) as Toma[]);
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

  const grupos = useMemo(() => {
    const map = new Map<string, Tratamiento[]>();
    for (const treatment of filtered) {
      const list = map.get(treatment.residente_id) ?? [];
      list.push(treatment);
      map.set(treatment.residente_id, list);
    }
    return Array.from(map.entries())
      .map(([residenteId, items]) => ({ residenteId, items }))
      .sort((a, b) => {
        const nameA = residentName(a.residenteId);
        const nameB = residentName(b.residenteId);
        return nameA.localeCompare(nameB, 'es');
      });
  }, [filtered, residentMap]);

  function residentName(id: string) {
    const resident = residentMap.get(id);
    return resident ? `${resident.nombre} ${resident.apellidos}`.trim() : 'Residente';
  }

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

  const toggleGrupo = (residenteId: string) => {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(residenteId)) next.delete(residenteId); else next.add(residenteId);
      return next;
    });
  };

  const marcaKey = (tratamientoId: string) => tratamientoId;
  const tomaGuardada = (tratamientoId: string): Toma | undefined => tomas.find((toma) => toma.tratamiento_id === tratamientoId);
  const marcaDe = (tratamientoId: string): Marca => {
    if (marcaKey(tratamientoId) in marcas) return marcas[tratamientoId];
    const guardada = tomaGuardada(tratamientoId);
    if (!guardada) return null;
    return guardada.tomada ? 'si' : 'no';
  };

  const setMarca = (tratamientoId: string, marca: Marca) => {
    setMarcas((prev) => ({ ...prev, [tratamientoId]: marca }));
    if (marca !== 'no') {
      setMotivosPendientes((prev) => {
        if (!(tratamientoId in prev)) return prev;
        const next = { ...prev };
        delete next[tratamientoId];
        return next;
      });
    }
  };

  const marcarTodas = (items: Tratamiento[]) => {
    setMarcas((prev) => {
      const next = { ...prev };
      for (const treatment of items) next[treatment.id] = 'si';
      return next;
    });
    setMotivosPendientes((prev) => {
      const next = { ...prev };
      for (const treatment of items) delete next[treatment.id];
      return next;
    });
  };

  const guardarGrupo = async (grupo: { residenteId: string; items: Tratamiento[] }) => {
    const pendientes: string[] = [];
    for (const treatment of grupo.items) {
      if (marcaDe(treatment.id) === 'no' && !(motivosPendientes[treatment.id] ?? tomaGuardada(treatment.id)?.motivo ?? '').trim()) pendientes.push(treatment.descripcion ?? treatment.id);
    }
    if (pendientes.length > 0) {
      setError(`Escribe el motivo de no tomar: ${pendientes.join(', ')}.`);
      return;
    }
    setGuardandoTomas(true);
    setError('');
    let fallo = false;
    for (const treatment of grupo.items) {
      const marca = marcaDe(treatment.id);
      if (marca === null) continue;
      const motivo = (motivosPendientes[treatment.id] ?? tomaGuardada(treatment.id)?.motivo ?? '').trim();
      const existente = tomaGuardada(treatment.id);
      const values = { tratamiento_id: treatment.id, fecha: fechaHoy, tomada: marca === 'si', motivo };
      const result = existente
        ? await supabase.from('crm_residencias_tratamiento_tomas').update({ tomada: values.tomada, motivo: values.motivo }).eq('tratamiento_id', treatment.id).eq('fecha', fechaHoy)
        : await supabase.from('crm_residencias_tratamiento_tomas').insert(values);
      if (result.error) {
        console.error('CRM-Residencias toma save failed', result.error);
        fallo = true;
        break;
      }
    }
    if (fallo) {
      setError('No se pudieron guardar algunas tomas. Revisa los valores e inténtalo de nuevo.');
    } else {
      setMarcas((prev) => {
        const next = { ...prev };
        for (const treatment of grupo.items) delete next[treatment.id];
        return next;
      });
      setMotivosPendientes((prev) => {
        const next = { ...prev };
        for (const treatment of grupo.items) delete next[treatment.id];
        return next;
      });
      await loadTratamientos();
    }
    setGuardandoTomas(false);
  };

  const imprimir = () => {
    const linea = window.open('', '_blank', 'width=900,height=700');
    if (!linea) { setError('No se pudo abrir la ventana de impresión.'); return; }
    const filas = grupos.map((grupo) => {
      const medicamentos = grupo.items.map((treatment) => {
        const marca = marcaDe(treatment.id);
        const guardada = tomaGuardada(treatment.id);
        const estado = marca === 'si' || (marca === null && guardada?.tomada) ? 'SÍ' : marca === 'no' || guardada?.tomada === false ? 'NO' : 'PENDIENTE';
        const motivo = (motivosPendientes[treatment.id] ?? guardada?.motivo ?? '').trim();
        const detalle = [treatment.descripcion, treatment.principio_activo, treatment.via_administracion, treatment.pauta_especial].filter(Boolean).join(' · ');
        return `<li>${detalle} — <strong>${estado}</strong>${motivo ? ` (${motivo})` : ''}</li>`;
      }).join('');
      return `<div class="residente"><h2>${residentName(grupo.residenteId)}</h2><ul>${medicamentos}</ul></div>`;
    }).join('');
    linea.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pautas de medicación</title><style>
      body { font-family: Arial, Helvetica, sans-serif; margin: 32px; color: #0F172A; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      .fecha { color: #64748B; font-size: 12px; margin-bottom: 24px; }
      .residente { margin-bottom: 20px; page-break-inside: avoid; }
      .residente h2 { font-size: 15px; margin: 0 0 6px; border-bottom: 1px solid #CBD5E1; padding-bottom: 4px; }
      ul { margin: 0; padding-left: 18px; }
      li { font-size: 13px; margin-bottom: 4px; line-height: 1.5; }
    </style></head><body>
      <h1>Pautas de medicación del día</h1>
      <div class="fecha">${new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
      ${filas}
    </body></html>`);
    linea.document.close();
    linea.focus();
    linea.print();
  };

  const totalMarcadas = grupos.reduce((count, grupo) => count + grupo.items.filter((treatment) => marcaDe(treatment.id) !== null).length, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Tratamientos</h2>
          <p className="text-sm mt-1" style={{ color: '#64748B' }}>Medicación por residente. Despliega cada persona para marcar si se la ha tomado.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={imprimir} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#334155' }}><Printer size={14} />Imprimir</button>
          {canCreate && <button type="button" onClick={openNew} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo tratamiento</button>}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1" style={cardStyle}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por residente o medicamento..." className="flex-1 bg-transparent text-sm outline-none" style={{ color: '#0F172A' }} /></div>
        <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm cursor-pointer" style={cardStyle}><input type="checkbox" checked={soloActivos} onChange={(event) => setSoloActivos(event.target.checked)} /><span style={{ color: '#334155' }}>Solo activos</span></label>
      </div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}

      {loading ? <div className="py-12 text-center"><Clock size={22} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando...</p></div> : filtered.length === 0 ? <div className="rounded-xl p-10 text-center" style={cardStyle}><Pill size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm font-medium" style={{ color: '#475569' }}>No hay tratamientos registrados.</p></div> : (
        <div className="space-y-3">
          {grupos.map((grupo) => {
            const expandido = expandidos.has(grupo.residenteId);
            const todasSi = grupo.items.every((treatment) => marcaDe(treatment.id) === 'si');
            const algunaNo = grupo.items.some((treatment) => marcaDe(treatment.id) === 'no');
            const marcadasGrupo = grupo.items.filter((treatment) => marcaDe(treatment.id) !== null).length;
            return (
              <article key={grupo.residenteId} className="rounded-xl overflow-hidden" style={cardStyle}>
                <div className="flex items-center justify-between gap-3 px-5 py-4">
                  <button type="button" onClick={() => toggleGrupo(grupo.residenteId)} className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer">
                    {expandido ? <ChevronDown size={18} style={{ color: '#047857' }} /> : <ChevronRight size={18} style={{ color: '#047857' }} />}
                    <span className="text-sm font-bold truncate" style={{ color: '#0F172A' }}>{residentName(grupo.residenteId)}</span>
                    <span className="text-xs px-2 py-0.5 rounded-md" style={{ backgroundColor: '#F0FDF4', color: '#166534' }}>{grupo.items.length} {grupo.items.length === 1 ? 'medicación' : 'medicaciones'}</span>
                    {todasSi && <span className="text-xs px-2 py-0.5 rounded-md" style={{ backgroundColor: '#DCFCE7', color: '#166534' }}>Todas tomadas</span>}
                    {algunaNo && <span className="text-xs px-2 py-0.5 rounded-md" style={{ backgroundColor: '#FEF2F2', color: '#B91C1C' }}>Con rechazos</span>}
                  </button>
                  <div className="flex items-center gap-2">
                    {canEdit && <button type="button" onClick={() => marcarTodas(grupo.items)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:opacity-90" style={{ backgroundColor: '#F0FDF4', color: '#166534' }}><CheckSquare size={13} />Todas</button>}
                    {canEdit && <button type="button" onClick={() => guardarGrupo(grupo)} disabled={guardandoTomas || marcadasGrupo === 0} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}>{guardandoTomas ? 'Guardando...' : 'Guardar'}</button>}
                  </div>
                </div>
                {expandido && (
                  <div className="px-5 pb-5 space-y-3">
                    {grupo.items.map((treatment) => {
                      const marca = marcaDe(treatment.id);
                      const guardada = tomaGuardada(treatment.id);
                      const motivoActual = motivosPendientes[treatment.id] ?? (marca === 'no' ? guardada?.motivo ?? '' : '');
                      const detalle = [treatment.descripcion, treatment.principio_activo, treatment.via_administracion, treatment.pauta_especial].filter(Boolean).join(' · ');
                      return (
                        <div key={treatment.id} className="rounded-lg p-4" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold" style={{ backgroundColor: treatment.activo ? '#F0FDF4' : '#F1F5F9', color: treatment.activo ? '#166534' : '#475569' }}>{treatment.activo ? 'Activo' : 'Finalizado'}</span>
                                {guardada && <span className="text-[11px] font-semibold" style={{ color: guardada.tomada ? '#166534' : '#B91C1C' }}>{guardada.tomada ? 'Guardada como SÍ hoy' : 'Guardada como NO hoy'}</span>}
                              </div>
                              <p className="text-sm font-medium mt-1.5" style={{ color: '#0F172A' }}>{detalle}</p>
                              <span className="text-xs flex items-center gap-1 mt-1" style={{ color: '#64748B' }}><Calendar size={12} />{treatment.fecha_inicio ? new Date(treatment.fecha_inicio).toLocaleDateString('es-ES') : 'Sin fecha'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              {canEdit && (
                                <>
                                  <button type="button" onClick={() => setMarca(treatment.id, marca === 'si' ? null : 'si')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={marca === 'si' ? { backgroundColor: '#047857', color: '#FFFFFF' } : { backgroundColor: '#FFFFFF', color: '#166534', border: '1px solid #A7F3D0' }}>Sí</button>
                                  <button type="button" onClick={() => setMarca(treatment.id, marca === 'no' ? null : 'no')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={marca === 'no' ? { backgroundColor: '#DC2626', color: '#FFFFFF' } : { backgroundColor: '#FFFFFF', color: '#B91C1C', border: '1px solid #FECACA' }}>No</button>
                                </>
                              )}
                              {canEdit && <button type="button" onClick={() => openEdit(treatment)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={14} style={{ color: '#0369A1' }} /></button>}
                              {canEdit && <button type="button" onClick={() => remove(treatment)} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={14} style={{ color: '#DC2626' }} /></button>}
                            </div>
                          </div>
                          {marca === 'no' && canEdit && (
                            <div className="mt-3">
                              <label className="block text-xs font-semibold mb-1.5" style={{ color: '#B91C1C' }}>Motivo de no tomar *</label>
                              <textarea value={motivoActual} onChange={(event) => setMotivosPendientes((prev) => ({ ...prev, [treatment.id]: event.target.value }))} rows={2} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} placeholder="Escribe el motivo..." />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {!loading && totalMarcadas > 0 && <p className="text-xs" style={{ color: '#64748B' }}>Hay {totalMarcadas} {totalMarcadas === 1 ? 'cambio sin guardar' : 'cambios sin guardar'} en la pestaña. Usa Guardar en cada residente para confirmarlos.</p>}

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
