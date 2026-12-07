import { useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, Building2, Pill, Users } from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { SeguimientoResidenteOption } from './CrmResidenciasSeguimientoModule';

interface Props {
  residentes: SeguimientoResidenteOption[];
}

interface EstadoRow { estado: string | null; count: number }

export default function CrmResidenciasEstadisticasModule({ residentes }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [incidencias, setIncidencias] = useState<EstadoRow[]>([]);
  const [actividades, setActividades] = useState<EstadoRow[]>([]);
  const [tratamientosActivos, setTratamientosActivos] = useState(0);
  const [tratamientosTotal, setTratamientosTotal] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      const [incidenciasResult, actividadesResult, tratamientosResult] = await Promise.all([
        supabase.from('crm_residencias_incidencias').select('estado'),
        supabase.from('crm_residencias_actividades').select('estado'),
        supabase.from('crm_residencias_tratamientos').select('activo'),
      ]);
      if (cancelled) return;
      const failed = incidenciasResult.error || actividadesResult.error || tratamientosResult.error;
      if (failed) {
        console.error('CRM-Residencias estadisticas load failed', { incidenciasResult, actividadesResult, tratamientosResult });
        setError('No se pudieron cargar las estadísticas.');
      } else {
        const countBy = (rows: { estado: string | null }[]): EstadoRow[] => {
          const map = new Map<string, number>();
          for (const row of rows as { estado: string | null }[]) {
            const key = row.estado ?? 'sin estado';
            map.set(key, (map.get(key) ?? 0) + 1);
          }
          return Array.from(map.entries()).map(([estado, count]) => ({ estado, count })).sort((a, b) => b.count - a.count);
        };
        setIncidencias(countBy((incidenciasResult.data ?? []) as { estado: string | null }[]));
        setActividades(countBy((actividadesResult.data ?? []) as { estado: string | null }[]));
        const treatments = ((tratamientosResult.data ?? []) as { activo: boolean | null }[]);
        setTratamientosTotal(treatments.length);
        setTratamientosActivos(treatments.filter((treatment) => treatment.activo).length);
      }
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const totalIncidencias = useMemo(() => incidencias.reduce((sum, row) => sum + row.count, 0), [incidencias]);
  const totalActividades = useMemo(() => actividades.reduce((sum, row) => sum + row.count, 0), [actividades]);
  const abiertas = incidencias.filter((row) => row.estado === 'abierta').reduce((sum, row) => sum + row.count, 0);

  const summaryCards: { label: string; value: string; icon: typeof Users; color: string; background: string }[] = [
    { label: 'Residentes activos', value: String(residentes.length), icon: Users, color: '#047857', background: '#ECFDF5' },
    { label: 'Incidencias totales', value: String(totalIncidencias), icon: Activity, color: '#B91C1C', background: '#FEF2F2' },
    { label: 'Tratamientos activos', value: `${tratamientosActivos} de ${tratamientosTotal}`, icon: Pill, color: '#0369A1', background: '#EFF6FF' },
    { label: 'Actividades registradas', value: String(totalActividades), icon: BarChart3, color: '#D97706', background: '#FFFBEB' },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>Estadísticas</h2>
        <p className="text-sm mt-1" style={{ color: '#64748B' }}>Resumen general del módulo de residencias.</p>
      </div>

      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><Building2 size={14} />{error}</div>}

      {loading ? <div className="py-12 text-center"><Activity size={22} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Calculando...</p></div> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {summaryCards.map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center mb-3" style={{ backgroundColor: card.background }}><Icon size={19} style={{ color: card.color }} /></div>
                  <p className="text-2xl font-bold" style={{ color: '#0F172A' }}>{card.value}</p>
                  <p className="text-xs mt-1" style={{ color: '#64748B' }}>{card.label}</p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { title: `Incidencias por estado${abiertas ? ` · ${abiertas} abierta(s)` : ''}`, rows: incidencias, accent: '#B91C1C' },
              { title: 'Actividades por estado', rows: actividades, accent: '#0369A1' },
            ].map((block) => (
              <div key={block.title} className="rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <h3 className="font-bold text-sm mb-4" style={{ color: '#0F172A' }}>{block.title}</h3>
                {block.rows.length === 0 ? <p className="text-xs" style={{ color: '#94A3B8' }}>Sin datos todavía.</p> : (
                  <div className="space-y-3">
                    {block.rows.map((row) => {
                      const total = block.rows.reduce((sum, item) => sum + item.count, 0) || 1;
                      return (
                        <div key={row.estado ?? 'sin-estado'}>
                          <div className="flex items-center justify-between text-xs mb-1"><span style={{ color: '#475569' }}>{row.estado}</span><span style={{ color: '#94A3B8' }}>{row.count}</span></div>
                          <div className="h-2 rounded-full" style={{ backgroundColor: '#F1F5F9' }}>
                            <div className="h-2 rounded-full" style={{ width: `${Math.round((row.count / total) * 100)}%`, backgroundColor: block.accent }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
