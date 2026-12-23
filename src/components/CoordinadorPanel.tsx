import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, AlertCircle, LogOut, UserCog, Building2, Users, Clock, KeyRound } from 'lucide-react';
import { supabase } from '../supabaseClient';
import ProfileSwitcher, { type ProfileOption } from './ProfileSwitcher';
import CrmAsignacionesTabs from './CrmAsignacionesTabs';
import CorreccionesFichajesModule from './CorreccionesFichajesModule';
import FichajesModule from './FichajesModule';

type Centro = { id: string; nombre: string };
type EmpleadoResumen = { id: string; nombre: string; apellidos: string | null; puesto: string | null; centro_trabajo: string | null; activo: boolean };
type SupervisorPanel = { id: string; nombre: string; email: string; centros: Centro[]; empleados: EmpleadoResumen[] };
interface Props {
  email: string;
  onLogout: () => void;
  availableProfiles?: ProfileOption[];
  onNavigateProfile?: (view: string) => void;
}

export default function CoordinadorPanel({ email, onLogout, availableProfiles, onNavigateProfile }: Props) {
  const [supervisores, setSupervisores] = useState<SupervisorPanel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'resumen' | 'fichajes' | 'permisos-crm'>('resumen');

  const [centros, setCentros] = useState<Centro[]>([]);
  const [centroSeleccionado, setCentroSeleccionado] = useState('');
  const [centrosLoading, setCentrosLoading] = useState(true);
  const [centrosError, setCentrosError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcErr } = await supabase.rpc('get_coordinador_panel');
      if (rpcErr) throw rpcErr;
      if (!Array.isArray(data)) throw new Error('Respuesta inesperada del servidor');
      setSupervisores(data as SupervisorPanel[]);
    } catch (e: unknown) {
      setSupervisores([]);
      setError(e instanceof Error ? e.message : 'Error al cargar supervisores');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCentros = useCallback(async () => {
    setCentrosLoading(true);
    setCentrosError('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No hay una sesión activa');
      const [{ data: assignments, error: assignmentsError }, { data: allCentros, error: centrosQueryError }] = await Promise.all([
        supabase.from('crm_usuario_centros').select('centro_id').eq('user_id', user.id),
        supabase.from('centros').select('id, nombre').order('nombre'),
      ]);
      if (assignmentsError) throw assignmentsError;
      if (centrosQueryError) throw centrosQueryError;
      const assignedIds = new Set((assignments ?? []).map((assignment: { centro_id: string }) => assignment.centro_id));
      const assignedCentros = ((allCentros ?? []) as Centro[]).filter((centro) => assignedIds.has(centro.id));
      setCentros(assignedCentros);
      setCentroSeleccionado((current) => current && assignedIds.has(current) ? current : '');
    } catch (e: unknown) {
      setCentros([]);
      setCentrosError(e instanceof Error ? e.message : 'No se pudieron cargar tus centros');
    } finally {
      setCentrosLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadCentros(); }, [loadCentros]);

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F8FAFC' }}>
      <header className="px-6 py-4 flex items-center justify-between" style={{ backgroundColor: '#0F766E', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="flex items-center gap-3">
          {availableProfiles && onNavigateProfile ? (
            <ProfileSwitcher currentLabel="Coordinador" options={availableProfiles} onNavigate={onNavigateProfile} headerText="#CCFBF1" />
          ) : (
            <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.2)' }}>
              <UserCog size={18} className="text-white" />
            </div>
          )}
          <div>
            <p className="text-white font-bold text-sm sm:text-lg tracking-tight">Panel de Coordinador</p>
            <p className="text-white/60 text-xs hidden sm:block">{email}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onNavigateProfile && (
            <button onClick={() => onNavigateProfile('crm')} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer transition-opacity hover:opacity-80"
              style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)' }}>
              <Users size={14} /> CRM
            </button>
          )}
          <button onClick={onLogout} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer transition-opacity hover:opacity-80"
            style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)' }}>
            <LogOut size={14} /> Salir
          </button>
        </div>
      </header>

      <nav className="max-w-4xl mx-auto px-6 pt-6">
        <div className="flex gap-1 p-1 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          {([['resumen', 'Resumen'], ['fichajes', 'Fichajes'], ['permisos-crm', 'Permisos en CRM']] as const).map(([tab, label]) => (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer transition-colors duration-150"
              style={activeTab === tab ? { backgroundColor: '#0F766E', color: '#FFFFFF' } : { color: '#64748B' }}>
              {tab === 'fichajes' ? <Clock size={15} /> : tab === 'permisos-crm' ? <KeyRound size={15} /> : null}
              {label}
            </button>
          ))}
        </div>
      </nav>

      <main className="max-w-4xl mx-auto p-6 space-y-8">
        {activeTab === 'permisos-crm' && <CrmAsignacionesTabs scopeRole="coordinador" />}

        {activeTab === 'fichajes' && (
          <section className="space-y-6">
            <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold flex items-center gap-2" style={{ color: '#0F172A' }}>
                    <Clock size={18} style={{ color: '#0F766E' }} /> Fichajes de tus centros
                  </h2>
                  <p className="text-sm mt-1" style={{ color: '#64748B' }}>Consulta y valida los fichajes de los centros que tienes asignados.</p>
                </div>
                {!centrosLoading && centros.length > 0 && (
                  <select
                    value={centroSeleccionado}
                    onChange={(event) => setCentroSeleccionado(event.target.value)}
                    className="px-3 py-2 rounded-lg text-sm outline-none cursor-pointer"
                    style={{ backgroundColor: '#F8FAFC', border: '1px solid #CBD5E1', color: '#1E293B' }}
                    aria-label="Centro de fichajes"
                  >
                    <option value="">Todos mis centros</option>
                    {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}</option>)}
                  </select>
                )}
              </div>
            </div>

            {centrosLoading ? (
              <div className="flex items-center justify-center py-16">
                <RefreshCw size={22} className="animate-spin" style={{ color: '#0F766E' }} />
              </div>
            ) : centrosError ? (
              <div className="rounded-2xl p-6 text-center" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
                <AlertCircle size={26} className="mx-auto mb-2" style={{ color: '#DC2626' }} />
                <p className="text-sm font-medium" style={{ color: '#DC2626' }}>{centrosError}</p>
                <button onClick={loadCentros} className="mt-3 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>Reintentar</button>
              </div>
            ) : centros.length === 0 ? (
              <div className="rounded-2xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <Building2 size={30} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} />
                <p className="text-sm font-medium" style={{ color: '#475569' }}>No tienes centros asignados</p>
              </div>
            ) : (
              <>
                <CorreccionesFichajesModule forcedCentro={centroSeleccionado} />
                <FichajesModule forcedCentro={centroSeleccionado} restrictedCentros={centros} />
              </>
            )}
          </section>
        )}

        {activeTab === 'resumen' && (
          <section>
          <h2 className="text-lg font-semibold mb-3" style={{ color: '#0F172A' }}>Supervisores a tu cargo</h2>
          <p className="text-sm mb-3" style={{ color: '#64748B' }}>Consulta los centros y empleados de cada supervisor. Esta vista es de solo lectura.</p>

          {loading ? (
            <div className="flex items-center justify-center py-20">
              <RefreshCw size={24} className="animate-spin" style={{ color: '#0F766E' }} />
            </div>
          ) : error ? (
            <div className="rounded-2xl p-6 text-center" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
              <AlertCircle size={28} className="mx-auto mb-2" style={{ color: '#DC2626' }} />
              <p className="text-sm font-medium" style={{ color: '#DC2626' }}>{error}</p>
              <button onClick={load} className="mt-4 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>Reintentar</button>
            </div>
          ) : supervisores.length === 0 ? (
            <div className="rounded-2xl p-12 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
              <UserCog size={40} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} />
              <p className="text-sm font-medium" style={{ color: '#64748B' }}>No tienes supervisores asignados</p>
              <p className="text-xs mt-1" style={{ color: '#94A3B8' }}>Contacta con RRHH para que te asignen supervisores</p>
            </div>
          ) : (
            supervisores.map((sup) => {
              const isOpen = openId === sup.id;
              return (
                <div key={sup.id} className="rounded-2xl overflow-hidden mb-3" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                  <button onClick={() => setOpenId(isOpen ? null : sup.id)}
                    className="w-full px-5 py-4 flex items-center gap-4 text-left cursor-pointer hover:bg-slate-50 transition-colors duration-150">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold" style={{ color: '#1E293B' }}>{sup.nombre}</p>
                      <p className="text-xs truncate" style={{ color: '#94A3B8' }}>{sup.email}</p>
                    </div>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-md" style={{ backgroundColor: '#EFF6FF', color: '#2563EB' }}>
                      {sup.centros.length} centro{sup.centros.length !== 1 ? 's' : ''}
                    </span>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-md" style={{ backgroundColor: '#F0FDFA', color: '#0F766E' }}>
                      {sup.empleados.length} empleado{sup.empleados.length !== 1 ? 's' : ''}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 space-y-4" style={{ borderTop: '1px solid #F1F5F9' }}>
                      <div className="pt-4">
                        <p className="text-xs font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5" style={{ color: '#2563EB' }}>
                          <Building2 size={12} /> Centros
                        </p>
                        {sup.centros.length === 0 ? (
                          <p className="text-xs" style={{ color: '#94A3B8' }}>Sin centros asignados</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {sup.centros.map((c) => (
                              <span key={c.id} className="text-xs font-medium px-2.5 py-1 rounded-lg"
                                style={{ backgroundColor: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' }}>{c.nombre}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5" style={{ color: '#0F766E' }}>
                          <Users size={12} /> Empleados
                        </p>
                        {sup.empleados.length === 0 ? (
                          <p className="text-xs" style={{ color: '#94A3B8' }}>Sin empleados en su alcance</p>
                        ) : (
                          <div className="divide-y" style={{ borderColor: '#F1F5F9' }}>
                            {sup.empleados.map((e) => (
                              <div key={e.id} className="py-2 flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate" style={{ color: '#1E293B' }}>
                                    {e.nombre}{e.apellidos ? ` ${e.apellidos}` : ''}
                                  </p>
                                  <p className="text-xs truncate" style={{ color: '#94A3B8' }}>
                                    {e.puesto || 'Sin puesto'}{e.centro_trabajo ? ` · ${e.centro_trabajo}` : ''}
                                  </p>
                                </div>
                                {!e.activo && (
                                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md" style={{ backgroundColor: '#FEF2F2', color: '#DC2626' }}>Inactivo</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
          </section>
        )}
      </main>
    </div>
  );
}
