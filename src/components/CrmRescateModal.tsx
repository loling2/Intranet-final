import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { X, AlertTriangle, Search, Check } from 'lucide-react';

export interface ResidenteOption { id: string; nombre: string; apellidos: string | null; }

interface Props {
  residentes: ResidenteOption[];
  residenteInicialId: string;
  onClose: () => void;
  onSaved: () => void;
}

const METODOS: { id: string; label: string }[] = [
  { id: 'quimico', label: 'Química (medicación)' },
  { id: 'fuerza_fisica', label: 'Sujeciones' },
  { id: 'ambos', label: 'Ambos' },
];

const inputStyle = { border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

function ahoraLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function nombreResidente(residente: ResidenteOption): string {
  return `${residente.nombre} ${residente.apellidos ?? ''}`.trim();
}

function mensajeErrorRegistro(message: string): string {
  if (message.includes('PIN_INCORRECTO')) return 'El PIN no es válido o no está activo en la intranet.';
  if (message.includes('RESIDENTE_NO_VISIBLE')) return 'No puedes registrar un rescate para este residente.';
  if (message.includes('MEDICACION_REQUERIDA')) return 'Indica la medicación administrada.';
  if (message.includes('DESCRIPCION_REQUERIDA')) return 'Describe el motivo y el tratamiento aplicado.';
  return 'No se pudo registrar el rescate. Inténtalo de nuevo.';
}

export default function CrmRescateModal({ residentes, residenteInicialId, onClose, onSaved }: Props) {
  const residenteInicial = residentes.find((residente) => residente.id === residenteInicialId);
  const [residenteId, setResidenteId] = useState(residenteInicialId);
  const [busquedaResidente, setBusquedaResidente] = useState(residenteInicial ? nombreResidente(residenteInicial) : '');
  const [fechaHora, setFechaHora] = useState(ahoraLocal);
  const [metodo, setMetodo] = useState('quimico');
  const [medicacion, setMedicacion] = useState('');
  const [dosis, setDosis] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [pin, setPin] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pinError, setPinError] = useState('');
  const [rescateCargando, setRescateCargando] = useState(false);

  const residentesFiltrados = useMemo(() => {
    const query = busquedaResidente.trim().toLowerCase();
    if (!query) return residentes.slice(0, 8);
    return residentes
      .filter((residente) => nombreResidente(residente).toLowerCase().includes(query))
      .slice(0, 8);
  }, [busquedaResidente, residentes]);

  useEffect(() => {
    let cancelado = false;
    if (!residenteId) {
      setMedicacion('');
      setDosis('');
      setDescripcion('');
      setRescateCargando(false);
      return () => { cancelado = true; };
    }
    setRescateCargando(true);
    Promise.all([
      supabase.from('crm_residente_rescates').select('observaciones').eq('usuario_servicio_id', residenteId).maybeSingle(),
      supabase.from('crm_rescate_lineas').select('nombre, dosis, indicaciones').eq('usuario_servicio_id', residenteId).order('orden'),
    ]).then(([rescateResult, lineasResult]) => {
      if (cancelado) return;
      const lineas = lineasResult.error ? [] : lineasResult.data ?? [];
      setMedicacion(lineas.map((linea) => linea.nombre).filter(Boolean).join(' · '));
      setDosis(lineas.map((linea) => linea.dosis).filter(Boolean).join(' · '));
      setDescripcion([
        rescateResult.error ? '' : rescateResult.data?.observaciones ?? '',
        ...lineas.map((linea) => linea.indicaciones).filter(Boolean),
      ].filter(Boolean).join('\n'));
      setRescateCargando(false);
    });
    return () => { cancelado = true; };
  }, [residenteId]);

  const requiereMedicacion = metodo === 'quimico' || metodo === 'ambos';

  function seleccionarResidente(residente: ResidenteOption): void {
    setResidenteId(residente.id);
    setBusquedaResidente(nombreResidente(residente));
    setError('');
  }

  function cambiarBusqueda(value: string): void {
    setBusquedaResidente(value);
    setResidenteId('');
    setError('');
  }

  function solicitarPin(): void {
    if (!residenteId) { setError('Busca y selecciona un residente'); return; }
    if (requiereMedicacion && !medicacion.trim()) { setError('Indica la medicación administrada'); return; }
    if (!descripcion.trim()) { setError('Describe el motivo y el tratamiento aplicado'); return; }
    setError('');
    setPinError('');
    setPin('');
    setPinModalOpen(true);
  }

  async function handleSave(): Promise<void> {
    if (!pin.trim()) { setPinError('Introduce el PIN para registrar el rescate'); return; }
    setSaving(true);
    setPinError('');
    const { error: registroError } = await supabase.rpc('crm_registrar_rescate', {
      p_usuario_servicio_id: residenteId,
      p_fecha_hora: new Date(fechaHora).toISOString(),
      p_metodo: metodo,
      p_medicacion: requiereMedicacion ? medicacion.trim() : '',
      p_dosis: requiereMedicacion ? dosis.trim() : '',
      p_descripcion: descripcion.trim(),
      p_pin: pin.trim(),
    });
    setSaving(false);
    if (registroError) {
      console.error('Error al registrar el rescate', registroError);
      setPinError(mensajeErrorRegistro(registroError.message ?? ''));
      return;
    }
    setPinModalOpen(false);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
      <div className="w-full max-w-md rounded-2xl p-6 max-h-[90vh] overflow-y-auto" style={{ backgroundColor: '#FFFFFF' }}>
        <div className="flex items-center justify-between mb-5">
          <h3 className="flex items-center gap-2 font-bold text-base" style={{ color: '#DC2626' }}>
            <AlertTriangle size={16} />Registrar rescate
          </h3>
          <button onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }} aria-label="Cerrar"><X size={14} /></button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Buscar residente *</label>
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={inputStyle}>
              <Search size={15} style={{ color: '#64748B' }} />
              <input
                type="search"
                value={busquedaResidente}
                onChange={(event) => cambiarBusqueda(event.target.value)}
                placeholder="Escribe nombre o apellidos"
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: '#0F172A' }}
                autoComplete="off"
              />
              {residenteId && <Check size={15} style={{ color: '#15803D' }} />}
            </div>
            {!residenteId && busquedaResidente.trim() && (
              <div className="mt-1 rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
                {residentesFiltrados.length > 0 ? residentesFiltrados.map((residente) => (
                  <button
                    key={residente.id}
                    type="button"
                    onClick={() => seleccionarResidente(residente)}
                    className="w-full text-left px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
                    style={{ color: '#0F172A' }}
                  >
                    {nombreResidente(residente)}
                  </button>
                )) : <p className="px-3 py-2 text-xs" style={{ color: '#64748B' }}>No hay residentes visibles con esa búsqueda.</p>}
              </div>
            )}
            <p className="text-[11px] mt-1" style={{ color: '#64748B' }}>Solo aparecen residentes de tus centros asignados.</p>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Fecha y hora *</label>
            <input type="datetime-local" value={fechaHora} onChange={(e) => setFechaHora(e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Método utilizado *</label>
            <select value={metodo} onChange={(e) => setMetodo(e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={inputStyle}>
              {METODOS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          {requiereMedicacion && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Medicación administrada *</label>
                <input type="text" value={medicacion} onChange={(e) => setMedicacion(e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Dosis</label>
                <input type="text" value={dosis} onChange={(e) => setDosis(e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} />
              </div>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Motivo y detalle del tratamiento *</label>
            <p className="text-[11px] mb-1" style={{ color: '#9A3412' }}>{rescateCargando ? 'Cargando el rescate permanente...' : 'Al elegir un residente se carga su rescate permanente, si tiene uno asignado.'}</p>
            <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={4} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} placeholder="Qué ocurrió, qué se aplicó y cómo evolucionó..." />
          </div>
          {error && <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>}
          <div className="flex gap-2">
            <button onClick={solicitarPin} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all disabled:opacity-60" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>Registrar rescate</button>
            <button onClick={onClose} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100 disabled:opacity-50" style={{ color: '#64748B' }}>Cancelar</button>
          </div>
        </div>
      </div>
      {pinModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(3px)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#FEF2F2' }}><AlertTriangle size={18} style={{ color: '#DC2626' }} /></div>
              <div>
                <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar rescate</h3>
                <p className="text-sm mt-1" style={{ color: '#475569' }}>Introduce el PIN para registrar este rescate. Esta acción quedará registrada.</p>
              </div>
            </div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label>
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              maxLength={12}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(event) => { if (event.key === 'Enter' && !saving) handleSave(); }}
              className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]"
              style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }}
            />
            {pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setPinModalOpen(false); setPin(''); setPinError(''); }} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={handleSave} disabled={saving || !pin.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}><AlertTriangle size={14} /> {saving ? 'Registrando...' : 'Registrar rescate'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
