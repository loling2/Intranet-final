import { useCallback, useEffect, useState } from 'react';
import { Wrench, RefreshCw, AlertTriangle, CheckCircle2, Clock, Search, Building2, ChevronDown } from 'lucide-react';
import { supabase } from '../supabaseClient';

interface Incidencia {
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

interface Centro { id: string; nombre: string }

const ESTADO_META: Record<string, { label: string; bg: string; text: string; dot: string }> = {
  pendiente: { label: 'Pendiente', bg: '#FEF3C7', text: '#92400E', dot: '#F59E0B' },
  urgente: { label: 'Urgente', bg: '#FEE2E2', text: '#991B1B', dot: '#EF4444' },
  resuelta: { label: 'Resuelta', bg: '#DCFCE7', text: '#166534', dot: '#22C55E' },
};

const meta = (estado: string) => ESTADO_META[estado] ?? { label: estado, bg: '#F1F5F9', text: '#475569', dot: '#94A3B8' };

export default function MantenimientoIncidencias() {
  const [incidencias, setIncidencias] = useState<Incidencia[]>([]);
  const [centros, setCentros] = useState<Centro[]>([]);
  const [filterCentro, setFilterCentro] = useState('');
  const [filterEstado, setFilterEstado] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [okId, setOkId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: err } = await supabase
      .from('crm_incidencias')
      .select('id, titulo, descripcion, estado, prioridad, fecha, fecha_resolucion, centro_id, creado_por_nombre, usuarios_servicios(nombre), centros(nombre)')
      .order('fecha', { ascending: false });
    if (err) {
      setError('No se pudieron cargar las incidencias. Inténtalo de nuevo.');
      console.error('load crm_incidencias failed', err);
      setIncidencias([]);
      setLoading(false);
      return;
    }
    const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => {
      const us = r.usuarios_servicios as { nombre: string } | null;
      const c = r.centros as { nombre: string } | null;
      return { ...(r as unknown as Incidencia), residente_nombre: us?.nombre ?? '—', centro_nombre: c?.nombre ?? null };
    });
    setIncidencias(rows);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    supabase.from('centros').select('id, nombre').order('nombre')
      .then(({ data }) => { if (data) setCentros(data as Centro[]); });
  }, []);

  const cambiarEstado = async (inc: Incidencia, estado: string) => {
    if (estado === inc.estado) return;
    setSavingId(inc.id); setError('');
    const { error: err } = await supabase
      .from('crm_incidencias')
      .update({ estado, fecha_resolucion: estado === 'resuelta' ? new Date().toISOString() : null })
      .eq('id', inc.id);
    if (err) {
      setError('No se pudo actualizar la incidencia. Inténtalo de nuevo.');
      console.error('update crm_incidencias failed', err);
    } else {
      setIncidencias((prev) => prev.map((i) => i.id === inc.id ? { ...i, estado, fecha_resolucion: estado === 'resuelta' ? new Date().toISOString() : null } : i));
      setOkId(inc.id);
      setTimeout(() => setOkId(null), 2000);
    }
    setSavingId(null);
  };

  const visible = incidencias.filter((i) => {
    if (filterCentro && i.centro_id !== filterCentro) return false;
    if (filterEstado && i.estado !== filterEstado) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!i.titulo.toLowerCase().includes(q) && !i.residente_nombre.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const counts = {
    pendiente: incidencias.filter((i) => i.estado === 'pendiente').length,
    urgente: incidencias.filter((i) => i.estado === 'urgente').length,
    resuelta: incidencias.filter((i) => i.estado === 'resuelta').length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Incidencias del CRM</h2>
          <p className="text-xs mt-0.5" style={{ color: '#94A3B8' }}>Incidencias registradas desde el CRM. Cambia el estado según avances.</p>
        </div>
        <button onClick={load} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer transition-all duration-200 hover:opacity-90"
          style={{ backgroundColor: '#FFF7ED', color: '#C2410C', border: '1px solid #FED7AA' }}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar
          <span className="text-xs font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#FFFFFF', color: '#C2410C' }}>{incidencias.length}</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {(['pendiente', 'urgente', 'resuelta'] as const).map((k) => (
          <div key={k} className="rounded-xl p-4" style={{ backgroundColor: ESTADO_META[k].bg, border: `1px solid ${ESTADO_META[k].dot}44` }}>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: ESTADO_META[k].text }}>{ESTADO_META[k].label}</p>
            <p className="text-2xl font-bold mt-1" style={{ color: ESTADO_META[k].text }}>{counts[k]}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: '#94A3B8' }} />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por título o residente..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl text-xs outline-none" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }} />
        </div>
        <select value={filterCentro} onChange={(e) => setFilterCentro(e.target.value)}
          className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}>
          <option value="">Todos los centros</option>
          {centros.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select value={filterEstado} onChange={(e) => setFilterEstado(e.target.value)}
          className="px-3 py-2.5 rounded-xl text-xs outline-none cursor-pointer" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#1E293B' }}>
          <option value="">Todos los estados</option>
          <option value="pendiente">Pendiente</option>
          <option value="urgente">Urgente</option>
          <option value="resuelta">Resuelta</option>
        </select>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
          <AlertTriangle size={14} style={{ color: '#DC2626' }} />
          <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} />
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center py-16 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <Wrench size={32} style={{ color: '#E2E8F0' }} />
          <p className="text-sm mt-3" style={{ color: '#94A3B8' }}>No hay incidencias que mostrar</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((inc) => {
            const em = meta(inc.estado);
            const guardando = savingId === inc.id;
            const guardado = okId === inc.id;
            return (
              <div key={inc.id} className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-block w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: em.dot }} />
                      <p className="text-sm font-semibold" style={{ color: '#1E293B' }}>{inc.titulo}</p>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: em.bg, color: em.text }}>{em.label}</span>
                      {inc.prioridad === 'urgente' && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ backgroundColor: '#FEE2E2', color: '#991B1B' }}>Prioridad urgente</span>
                      )}
                    </div>
                    {inc.descripcion && <p className="text-xs mt-1.5" style={{ color: '#64748B', lineHeight: 1.5 }}>{inc.descripcion}</p>}
                    <div className="flex items-center gap-3 mt-2 flex-wrap text-xs" style={{ color: '#94A3B8' }}>
                      <span className="flex items-center gap-1"><Building2 size={12} /> {inc.centro_nombre ?? 'Sin centro'}</span>
                      <span>Residente: {inc.residente_nombre}</span>
                      <span className="flex items-center gap-1"><Clock size={12} /> {new Date(inc.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })} {new Date(inc.fecha).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                      {inc.creado_por_nombre && <span>Registrada por {inc.creado_por_nombre}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {guardado && <CheckCircle2 size={16} style={{ color: '#16A34A' }} />}
                    <div className="relative">
                      <select
                        value={inc.estado}
                        onChange={(e) => cambiarEstado(inc, e.target.value)}
                        disabled={guardando}
                        className="appearance-none pl-3 pr-8 py-2 rounded-lg text-xs font-semibold outline-none cursor-pointer disabled:opacity-60"
                        style={{ backgroundColor: em.bg, color: em.text, border: `1px solid ${em.dot}55` }}
                      >
                        <option value="pendiente">Pendiente</option>
                        <option value="urgente">Urgente</option>
                        <option value="resuelta">Resuelta</option>
                      </select>
                      <ChevronDown size={13} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: em.text }} />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
