import { useEffect, useMemo, useState } from 'react';
import { Users, LogOut, KeyRound, ChevronLeft, Building2, Clock } from 'lucide-react';
import { supabase } from '../supabaseClient';
import ProfileSwitcher, { type ProfileOption } from './ProfileSwitcher';
import ChangePasswordModal from './ChangePasswordModal';

interface CrmResidenciasPestana {
  id: string;
  clave: string;
  nombre: string;
  seccion: string;
  orden: number;
}

interface CrmResidenciasPanelProps {
  email: string;
  onLogout: () => void;
  onNavigateEmployee?: () => void;
  availableProfiles?: ProfileOption[];
  onNavigateProfile?: (view: string) => void;
}

export default function CrmResidenciasPanel({
  email,
  onLogout,
  onNavigateEmployee,
  availableProfiles,
  onNavigateProfile,
}: CrmResidenciasPanelProps) {
  const [pestanas, setPestanas] = useState<CrmResidenciasPestana[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [showChangePassword, setShowChangePassword] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('crm_residencias_pestanas')
      .select('id, clave, nombre, seccion, orden')
      .eq('activo', true)
      .order('orden')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setLoadError('No se pudieron cargar las pestañas del panel.');
          setLoading(false);
          return;
        }
        const list = (data ?? []) as CrmResidenciasPestana[];
        setPestanas(list);
        if (list.length > 0) setActiveTabId(list[0].id);
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const secciones = useMemo(() => {
    const map = new Map<string, CrmResidenciasPestana[]>();
    for (const p of pestanas) {
      const list = map.get(p.seccion) ?? [];
      list.push(p);
      map.set(p.seccion, list);
    }
    return Array.from(map.entries());
  }, [pestanas]);

  const activeTab = pestanas.find((p) => p.id === activeTabId) ?? null;

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F8FAFC' }}>
      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}

      {/* Header */}
      <header className="sticky top-0 z-50" style={{ background: 'linear-gradient(135deg, #064E3B, #047857)', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {availableProfiles && onNavigateProfile ? (
              <ProfileSwitcher currentLabel="CRM-Residencias" options={availableProfiles} onNavigate={onNavigateProfile} headerText="#D1FAE5" />
            ) : (
              onNavigateEmployee ? (
                <button onClick={onNavigateEmployee} title="Volver"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center flex-shrink-0 cursor-pointer transition-all hover:opacity-80"
                  style={{ backgroundColor: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#D1FAE5' }}>
                  <ChevronLeft size={16} />
                </button>
              ) : null
            )}
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.2)' }}>
              <Building2 size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-white font-bold text-sm sm:text-lg tracking-tight">CRM-Residencias</h1>
              <p className="text-white/50 text-xs hidden sm:block">Gestión clínica y social de residentes</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
            {onNavigateEmployee && (
              <button onClick={onNavigateEmployee}
                className="hidden md:flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-all"
                style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#6EE7B7', border: '1px solid rgba(16,185,129,0.2)' }}>
                <Users size={12} /><span>Mi perfil empleado</span>
              </button>
            )}
            <div className="text-right hidden lg:block">
              <p className="text-white text-xs font-medium truncate max-w-[140px]">{email}</p>
              <p className="text-white/50 text-xs">CRM-Residencias</p>
            </div>
            <button onClick={onLogout}
              className="flex items-center gap-1.5 px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-all"
              style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.15)' }}>
              <LogOut size={13} /><span className="hidden sm:inline">Cerrar Sesión</span>
            </button>
            <button onClick={() => setShowChangePassword(true)}
              className="flex items-center gap-1.5 px-2 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-all"
              style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#D1FAE5', border: '1px solid rgba(255,255,255,0.12)' }}>
              <KeyRound size={13} /><span className="hidden lg:inline">Cambiar Contraseña</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loading ? (
          <div className="text-center py-16">
            <Clock size={24} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} />
            <p className="text-sm" style={{ color: '#64748B' }}>Cargando pestañas...</p>
          </div>
        ) : loadError ? (
          <div className="text-center py-16 rounded-xl" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
            <p className="text-sm font-medium" style={{ color: '#DC2626' }}>{loadError}</p>
          </div>
        ) : pestanas.length === 0 ? (
          <div className="text-center py-16 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
            <Building2 size={32} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} />
            <p className="text-sm font-medium" style={{ color: '#475569' }}>No hay pestañas configuradas</p>
          </div>
        ) : (
          <>
            {/* Navegación por secciones */}
            <div className="space-y-4 mb-8">
              {secciones.map(([seccion, items]) => (
                <div key={seccion}>
                  <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: '#94A3B8' }}>{seccion}</p>
                  <div className="flex flex-wrap gap-1 p-1 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                    {items.map((tab) => {
                      const isActive = activeTabId === tab.id;
                      return (
                        <button key={tab.id} onClick={() => setActiveTabId(tab.id)}
                          className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer whitespace-nowrap flex-shrink-0"
                          style={{ backgroundColor: isActive ? '#047857' : 'transparent', color: isActive ? '#FFFFFF' : '#64748B' }}>
                          {tab.nombre}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Contenido de la pestaña activa */}
            <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
              <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}>
                <Users size={22} style={{ color: '#047857' }} />
              </div>
              <h2 className="font-bold text-base mb-1" style={{ color: '#0F172A' }}>{activeTab?.nombre ?? 'Pestaña'}</h2>
              <p className="text-sm" style={{ color: '#64748B' }}>
                Módulo «{activeTab?.nombre}» de CRM-Residencias. La estructura de datos ya está creada; la pantalla de gestión se construirá sobre sus tablas.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
