import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { Plus, X, Trash2, Clock, Users, User, Search, KeyRound, CalendarClock } from 'lucide-react';

interface Props {
  usuarioId: string;
  usuarioNombre: string;
  autorNombre: string;
  isAdmin: boolean;
}

interface Reagendamiento {
  fecha_nueva: string;
  hora_inicio_nueva: string;
  hora_fin_nueva: string;
  motivo: string;
  pin_usuario_nombre: string;
}

interface Sesion {
  id: string;
  tipo: string;
  tipo_profesional: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  descripcion: string;
  objetivos: string;
  resultados: string;
  participante_nombre: string;
  autor_nombre: string;
  ultimo_reagendamiento?: Reagendamiento;
}

interface Residente {
  id: string;
  nombre: string;
}

const PROFESIONALES: Record<string, string> = {
  psicologia: 'Psicología', trabajo_social: 'Trabajo Social', enfermeria: 'Enfermería',
  terapia_ocupacional: 'Terapia Ocupacional', fisioterapia: 'Fisioterapia', logopedia: 'Logopedia', medicina: 'Medicina',
  psiquiatria: 'Psiquiatría', educacion_social: 'Educación Social', integracion_social: 'Integración Social',
  coordinacion: 'Coordinación', otra: 'Otra',
};

function currentDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function mapSessionError(error: unknown, reschedule = false): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('PIN_REQUIRED')) return 'Introduce el PIN para continuar.';
  if (message.includes('PIN_INVALID')) return 'El PIN no es válido.';
  if (message.includes('PARTICIPANT_REQUIRED')) return 'Selecciona al menos un participante.';
  if (message.includes('PARTICIPANT_NOT_AUTHORIZED') || message.includes('SESSION_NOT_AUTHORIZED')) return 'No tienes permiso para realizar esta acción.';
  if (message.includes('INVALID_TIME')) return 'Revisa las horas introducidas.';
  if (message.includes('INVALID_TIME_RANGE')) return 'La hora de fin debe ser posterior a la hora de inicio.';
  if (message.includes('REASON_REQUIRED')) return 'Escribe el motivo del cambio.';
  if (message.includes('SESSION_NOT_FOUND')) return 'La sesión ya no está disponible.';
  return reschedule ? 'No se pudo re-agendar la sesión.' : 'No se pudo guardar la sesión.';
}

export default function CrmSesionesModule({ usuarioId, usuarioNombre, isAdmin }: Props) {
  const [sesiones, setSesiones] = useState<Sesion[]>([]);
  const [residentes, setResidentes] = useState<Residente[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [tipo, setTipo] = useState('individual');
  const [tipoProf, setTipoProf] = useState('psicologia');
  const [fecha, setFecha] = useState(currentDate());
  const [horaInicio, setHoraInicio] = useState('');
  const [horaFin, setHoraFin] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [objetivos, setObjetivos] = useState('');
  const [resultados, setResultados] = useState('');
  const [participantSearch, setParticipantSearch] = useState('');
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [rescheduleSession, setRescheduleSession] = useState<Sesion | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleStart, setRescheduleStart] = useState('');
  const [rescheduleEnd, setRescheduleEnd] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [showReschedulePin, setShowReschedulePin] = useState(false);
  const [reschedulePin, setReschedulePin] = useState('');
  const [reschedulePinError, setReschedulePinError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [{ data: directData, error: directError }, { data: linkData, error: linkError }] = await Promise.all([
      supabase.from('crm_sesiones').select('*').eq('usuario_servicio_id', usuarioId),
      supabase.from('crm_sesiones_participantes').select('sesion_id').eq('usuario_servicio_id', usuarioId),
    ]);
    if (directError || linkError) {
      setLoadError('No se pudieron cargar las sesiones.');
      setSesiones([]);
      setLoading(false);
      return;
    }

    const linkedIds = [...new Set(((linkData ?? []) as { sesion_id: string }[]).map((row) => row.sesion_id))];
    let linkedData: unknown[] = [];
    if (linkedIds.length > 0) {
      const { data, error: linkedError } = await supabase.from('crm_sesiones').select('*').in('id', linkedIds);
      if (linkedError) {
        setLoadError('No se pudieron cargar las sesiones.');
        setSesiones([]);
        setLoading(false);
        return;
      }
      linkedData = data ?? [];
    }

    const sessionMap = new Map<string, Sesion>();
    for (const row of [...(directData ?? []), ...linkedData] as Sesion[]) sessionMap.set(row.id, row);
    const sessionIds = [...sessionMap.keys()];
    let latestBySession = new Map<string, Reagendamiento>();
    if (sessionIds.length > 0) {
      const { data: historyData } = await supabase
        .from('crm_sesiones_reagendamientos')
        .select('sesion_id, fecha_nueva, hora_inicio_nueva, hora_fin_nueva, motivo, pin_usuario_nombre, created_at')
        .in('sesion_id', sessionIds)
        .order('created_at', { ascending: false });
      for (const row of (historyData ?? []) as (Reagendamiento & { sesion_id: string })[]) {
        if (!latestBySession.has(row.sesion_id)) latestBySession.set(row.sesion_id, row);
      }
    }

    const rows = [...sessionMap.values()]
      .map((session) => ({ ...session, ultimo_reagendamiento: latestBySession.get(session.id) }))
      .sort((a, b) => `${b.fecha} ${b.hora_inicio}`.localeCompare(`${a.fecha} ${a.hora_inicio}`));
    setSesiones(rows);
    setLoading(false);
  }, [usuarioId]);

  const loadResidentes = useCallback(async () => {
    const { data } = await supabase.rpc('get_my_crm_pacientes');
    setResidentes(((data ?? []) as { id: string; nombre: string; apellidos: string | null }[]).map((resident) => ({
      id: resident.id,
      nombre: `${resident.nombre} ${resident.apellidos ?? ''}`.trim(),
    })));
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadResidentes(); }, [loadResidentes]);

  const filteredResidents = residentes.filter((resident) =>
    resident.nombre.toLocaleLowerCase('es-ES').includes(participantSearch.trim().toLocaleLowerCase('es-ES'))
  );

  const selectedParticipants = selectedParticipantIds.map((id) => ({
    id,
    nombre: residentes.find((resident) => resident.id === id)?.nombre ?? (id === usuarioId ? usuarioNombre : 'Residente'),
  }));

  function resetForm() {
    setTipo('individual');
    setTipoProf('psicologia');
    setFecha(currentDate());
    setHoraInicio('');
    setHoraFin('');
    setDescripcion('');
    setObjetivos('');
    setResultados('');
    setParticipantSearch('');
    setSelectedParticipantIds([usuarioId]);
    setError('');
  }

  function openForm() {
    resetForm();
    setShowForm(true);
  }

  function toggleParticipant(id: string) {
    if (tipo === 'individual') return;
    setSelectedParticipantIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function handleSave() {
    if (!descripcion.trim()) { setError('La descripción es obligatoria.'); return; }
    if (selectedParticipantIds.length === 0) { setError('Selecciona al menos un participante.'); return; }
    setError('');
    setPin('');
    setPinError('');
    setShowPin(true);
  }

  async function saveWithPin() {
    if (!pin.trim()) { setPinError('Introduce el PIN para continuar.'); return; }
    setSaving(true);
    setPinError('');
    try {
      const { error: saveError } = await supabase.rpc('crm_crear_sesion_con_pin', {
        p_tipo: tipo,
        p_usuario_servicio_id: tipo === 'individual' ? usuarioId : null,
        p_participante_ids: selectedParticipantIds,
        p_tipo_profesional: tipoProf,
        p_fecha: fecha,
        p_hora_inicio: horaInicio,
        p_hora_fin: horaFin,
        p_descripcion: descripcion.trim(),
        p_objetivos: objetivos.trim(),
        p_resultados: resultados.trim(),
        p_pin: pin.trim(),
      });
      if (saveError) throw saveError;
      setShowPin(false);
      setShowForm(false);
      resetForm();
      await load();
    } catch (saveError) {
      console.error('CRM session creation failed', saveError);
      setPinError(mapSessionError(saveError));
    } finally {
      setSaving(false);
    }
  }

  function openReschedule(session: Sesion) {
    setRescheduleSession(session);
    setRescheduleDate(session.fecha);
    setRescheduleStart(session.hora_inicio ?? '');
    setRescheduleEnd(session.hora_fin ?? '');
    setRescheduleReason('');
    setReschedulePin('');
    setReschedulePinError('');
  }

  function requestReschedulePin() {
    if (!rescheduleReason.trim()) { setReschedulePinError('Escribe el motivo del cambio.'); return; }
    setReschedulePinError('');
    setReschedulePin('');
    setShowReschedulePin(true);
  }

  async function rescheduleWithPin() {
    if (!rescheduleSession) return;
    if (!reschedulePin.trim()) { setReschedulePinError('Introduce el PIN para confirmar el cambio.'); return; }
    setSaving(true);
    setReschedulePinError('');
    try {
      const { error: saveError } = await supabase.rpc('crm_reagendar_sesion_con_pin', {
        p_sesion_id: rescheduleSession.id,
        p_fecha_nueva: rescheduleDate,
        p_hora_inicio_nueva: rescheduleStart,
        p_hora_fin_nueva: rescheduleEnd,
        p_motivo: rescheduleReason.trim(),
        p_pin: reschedulePin.trim(),
      });
      if (saveError) throw saveError;
      setShowReschedulePin(false);
      setRescheduleSession(null);
      await load();
    } catch (saveError) {
      console.error('CRM session rescheduling failed', saveError);
      setReschedulePinError(mapSessionError(saveError, true));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const { error: deleteError } = await supabase.from('crm_sesiones').delete().eq('id', id);
    if (deleteError) {
      setLoadError('No se pudo eliminar la sesión.');
      return;
    }
    await load();
  }

  const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
  const inputStyle = { border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>Sesiones profesionales</h3>
        <button onClick={openForm} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
          <Plus size={12} />Nueva sesión
        </button>
      </div>

      {loadError && <p className="text-xs rounded-lg px-3 py-2" style={{ color: '#B91C1C', backgroundColor: '#FEF2F2' }}>{loadError}</p>}
      {loading ? (
        <div className="text-center py-8"><Clock size={20} className="mx-auto mb-2 animate-spin" style={{ color: '#0369A1' }} /></div>
      ) : sesiones.length === 0 ? (
        <div className="text-center py-8 rounded-xl" style={cardStyle}>
          <Users size={28} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} />
          <p className="text-sm" style={{ color: '#94A3B8' }}>No hay sesiones registradas</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sesiones.map((session) => (
            <div key={session.id} className="rounded-xl p-4" style={cardStyle}>
              <div className="flex items-start justify-between mb-2 gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: session.tipo === 'individual' ? '#EFF6FF' : '#ECFDF5' }}>
                    {session.tipo === 'individual' ? <User size={13} style={{ color: '#0369A1' }} /> : <Users size={13} style={{ color: '#047857' }} />}
                  </div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md" style={{ backgroundColor: session.tipo === 'individual' ? '#EFF6FF' : '#ECFDF5', color: session.tipo === 'individual' ? '#0369A1' : '#047857' }}>
                    {session.tipo === 'individual' ? 'Individual' : 'Grupal'}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>
                    {PROFESIONALES[session.tipo_profesional] ?? session.tipo_profesional}
                  </span>
                  <span className="text-xs" style={{ color: '#94A3B8' }}>{session.fecha}{session.hora_inicio ? ` ${session.hora_inicio}` : ''}{session.hora_fin ? `-${session.hora_fin}` : ''}</span>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => openReschedule(session)} className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:bg-amber-50" style={{ backgroundColor: '#FFFBEB', color: '#B45309' }}>
                    <CalendarClock size={12} /> Re-agendar
                  </button>
                  {isAdmin && <button onClick={() => void handleDelete(session.id)} className="w-6 h-6 rounded-md flex items-center justify-center cursor-pointer hover:bg-red-50" style={{ color: '#DC2626' }} aria-label="Eliminar sesión"><Trash2 size={12} /></button>}
                </div>
              </div>
              <p className="text-sm" style={{ color: '#1E293B' }}>{session.descripcion}</p>
              {session.objetivos && <p className="text-xs mt-1" style={{ color: '#475569' }}><strong>Objetivos:</strong> {session.objetivos}</p>}
              {session.resultados && <p className="text-xs mt-1" style={{ color: '#475569' }}><strong>Resultados:</strong> {session.resultados}</p>}
              {session.participante_nombre && <p className="text-xs mt-1" style={{ color: '#64748B' }}><strong>Participantes:</strong> {session.participante_nombre}</p>}
              {session.ultimo_reagendamiento && <p className="text-xs mt-2 rounded-lg px-2.5 py-2" style={{ color: '#92400E', backgroundColor: '#FFFBEB' }}><strong>Re-agendada:</strong> {session.ultimo_reagendamiento.motivo}{session.ultimo_reagendamiento.pin_usuario_nombre ? ` · ${session.ultimo_reagendamiento.pin_usuario_nombre}` : ''}</p>}
              {session.autor_nombre && <p className="text-xs mt-1" style={{ color: '#94A3B8' }}>Registrada por {session.autor_nombre}</p>}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-lg rounded-2xl p-6 max-h-[90vh] overflow-y-auto" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Nueva sesión</h3>
              <button onClick={() => setShowForm(false)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><X size={14} /></button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Tipo</label>
                  <select value={tipo} onChange={(event) => { setTipo(event.target.value); if (event.target.value === 'individual') setSelectedParticipantIds([usuarioId]); }} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={inputStyle}>
                    <option value="individual">Individual</option><option value="grupal">Grupal</option>
                  </select></div>
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Profesional</label>
                  <select value={tipoProf} onChange={(event) => setTipoProf(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none cursor-pointer" style={inputStyle}>
                    {Object.entries(PROFESIONALES).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
                  </select></div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Fecha</label><input type="date" value={fecha} onChange={(event) => setFecha(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora inicio</label><input type="time" value={horaInicio} onChange={(event) => setHoraInicio(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
                <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora fin</label><input type="time" value={horaFin} onChange={(event) => setHoraFin(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Participante(s) *</label>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={inputStyle}><Search size={15} style={{ color: '#64748B' }} /><input type="text" value={participantSearch} onChange={(event) => setParticipantSearch(event.target.value)} className="flex-1 bg-transparent text-sm outline-none" placeholder="Buscar usuario por nombre..." /><button type="button" onClick={() => setParticipantSearch('')} className="cursor-pointer" style={{ color: '#94A3B8' }} aria-label="Limpiar búsqueda"><X size={14} /></button></div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {selectedParticipants.map((participant) => <span key={participant.id} className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium" style={{ backgroundColor: '#E0F2FE', color: '#0369A1' }}>{participant.nombre}{tipo === 'grupal' && <button type="button" onClick={() => toggleParticipant(participant.id)} className="cursor-pointer" aria-label={`Quitar ${participant.nombre}`}><X size={11} /></button>}</span>)}
                </div>
                {participantSearch.trim() && <div className="max-h-36 overflow-y-auto space-y-1 rounded-lg p-1 mt-2" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                  {filteredResidents.length === 0 ? <p className="px-3 py-2 text-xs" style={{ color: '#64748B' }}>No se encontraron usuarios.</p> : filteredResidents.map((resident) => {
                    const selected = selectedParticipantIds.includes(resident.id);
                    return <button key={resident.id} type="button" onClick={() => toggleParticipant(resident.id)} className="w-full text-left px-3 py-2 rounded-md text-sm cursor-pointer" style={{ backgroundColor: selected ? '#DBEAFE' : 'transparent', color: selected ? '#1D4ED8' : '#475569' }}><span className="mr-2">{selected ? '✓' : '○'}</span>{resident.nombre}</button>;
                  })}
                </div>}
                <p className="text-xs mt-1" style={{ color: '#64748B' }}>{tipo === 'individual' ? 'El residente de esta ficha queda seleccionado automáticamente.' : 'Puedes seleccionar varios usuarios para una sesión grupal.'}</p>
              </div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Descripción *</label><textarea value={descripcion} onChange={(event) => setDescripcion(event.target.value)} rows={3} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} /></div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Objetivos</label><input type="text" value={objetivos} onChange={(event) => setObjetivos(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div>
              <div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Resultados</label><textarea value={resultados} onChange={(event) => setResultados(event.target.value)} rows={2} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} /></div>
              {error && <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>}
              <div className="flex gap-2"><button onClick={() => void handleSave()} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>{saving ? 'Guardando...' : 'Continuar con PIN'}</button><button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>Cancelar</button></div>
            </div>
          </div>
        </div>
      )}

      {showPin && <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-start gap-3 mb-5"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#EFF6FF' }}><KeyRound size={18} style={{ color: '#0369A1' }} /></div><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar sesión</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>Introduce un PIN activo para guardar la sesión y registrar quién la crea.</p></div></div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label><input autoFocus type="password" inputMode="numeric" maxLength={12} value={pin} onChange={(event) => setPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={inputStyle} />{pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={() => { setShowPin(false); setPin(''); setPinError(''); }} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => void saveWithPin()} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>{saving ? 'Guardando...' : 'Guardar sesión'}</button></div></div></div>}

      {rescheduleSession && <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}><div className="w-full max-w-md rounded-2xl p-6" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-4"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Re-agendar sesión</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>Nueva fecha y horario para la sesión</p></div><button onClick={() => setRescheduleSession(null)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><X size={14} /></button></div><div className="space-y-4"><div className="grid grid-cols-3 gap-3"><div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Fecha</label><input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div><div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora inicio</label><input type="time" value={rescheduleStart} onChange={(event) => setRescheduleStart(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div><div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Hora fin</label><input type="time" value={rescheduleEnd} onChange={(event) => setRescheduleEnd(event.target.value)} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={inputStyle} /></div></div><div><label className="block text-xs font-medium mb-1" style={{ color: '#475569' }}>Motivo del cambio *</label><textarea value={rescheduleReason} onChange={(event) => setRescheduleReason(event.target.value)} rows={3} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} placeholder="Ej.: Se cambia porque el usuario no se encuentra bien." /></div>{reschedulePinError && <p className="text-xs" style={{ color: '#DC2626' }}>{reschedulePinError}</p>}<div className="flex gap-2"><button onClick={requestReschedulePin} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#B45309', color: '#FFFFFF' }}>Continuar con PIN</button><button onClick={() => setRescheduleSession(null)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>Cancelar</button></div></div></div></div>}

      {showReschedulePin && <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-sm rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-start gap-3 mb-5"><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#FFFBEB' }}><KeyRound size={18} style={{ color: '#B45309' }} /></div><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar re-agendado</h3><p className="text-sm mt-1" style={{ color: '#64748B' }}>Introduce un PIN para confirmar el cambio y guardar el motivo.</p></div></div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label><input autoFocus type="password" inputMode="numeric" maxLength={12} value={reschedulePin} onChange={(event) => setReschedulePin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void rescheduleWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={inputStyle} />{reschedulePinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{reschedulePinError}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={() => { setShowReschedulePin(false); setReschedulePin(''); setReschedulePinError(''); }} disabled={saving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => void rescheduleWithPin()} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#B45309', color: '#FFFFFF' }}>{saving ? 'Guardando...' : 'Confirmar cambio'}</button></div></div></div>}
    </div>
  );
}
