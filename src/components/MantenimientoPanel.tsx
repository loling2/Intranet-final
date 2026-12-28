import { useState } from 'react';
import { Wrench, LogOut, ShieldCheck } from 'lucide-react';
import { AuthProvider } from '../context/AuthContext';
import { SocietyProvider } from '../context/SocietyContext';
import ProfileSwitcher, { type ProfileOption } from './ProfileSwitcher';
import MantenimientoIncidencias from './MantenimientoIncidencias';

interface Props {
  email: string;
  onLogout: () => void;
  availableProfiles?: ProfileOption[];
  onNavigateProfile?: (view: string) => void;
}

export default function MantenimientoPanel({ email, onLogout, availableProfiles, onNavigateProfile }: Props) {
  const [showHelp, setShowHelp] = useState(false);

  return (
    <AuthProvider>
      <SocietyProvider>
        <div className="min-h-screen" style={{ backgroundColor: '#FFF7ED' }}>
          {/* Header */}
          <header
            className="sticky top-0 z-50"
            style={{ background: 'linear-gradient(135deg, #7C2D12, #C2410C)', borderBottom: '1px solid rgba(255,255,255,0.1)' }}
          >
            <div className="max-w-screen-xl mx-auto px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}>
                  <Wrench size={18} style={{ color: '#FFFFFF' }} />
                </div>
                <div>
                  <h1 className="font-bold text-sm" style={{ color: '#FFFFFF' }}>Panel de Mantenimiento</h1>
                  <p className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>{email}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {availableProfiles && onNavigateProfile ? (
                  <ProfileSwitcher currentLabel="Mantenimiento" options={availableProfiles} onNavigate={onNavigateProfile} headerText="#FED7AA" />
                ) : null}
                <button
                  onClick={() => setShowHelp(!showHelp)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors"
                  style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }}
                >
                  <ShieldCheck size={14} />
                  <span className="hidden sm:inline">Ayuda</span>
                </button>
                <button
                  onClick={onLogout}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors"
                  style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }}
                >
                  <LogOut size={14} /> Salir
                </button>
              </div>
            </div>
          </header>

          <main className="max-w-screen-xl mx-auto px-6 py-6">
            {showHelp ? (
              <div className="rounded-xl p-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #FED7AA' }}>
                <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Cómo funciona Mantenimiento</h2>
                <p className="text-sm mt-2" style={{ color: '#64748B', lineHeight: 1.6 }}>
                  Aquí aparecen las incidencias que el personal registra desde el CRM de cada centro. Revisa la lista, filtra por centro o estado y marca cada incidencia como resuelta cuando termine el trabajo. Las urgentes se muestran destacadas.
                </p>
              </div>
            ) : (
              <MantenimientoIncidencias maintenanceOnly />
            )}
          </main>
        </div>
      </SocietyProvider>
    </AuthProvider>
  );
}
