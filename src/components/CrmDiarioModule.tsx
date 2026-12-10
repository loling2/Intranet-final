import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import {
  Plus, KeyRound, Clock, Calendar, ChevronLeft, ChevronRight, BookOpen, User,
} from 'lucide-react';

interface Props {
  usuarioId: string;
  usuarioNombre: string;
}

interface NotaDiario {
  id: string;
  fecha: string;
  puesto: string;
  contenido: string;
  autor_nombre: string | null;
  created_at: string;
}

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function formatISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDisplay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export default function CrmDiarioModule({ usuarioId, usuarioNombre }: Props) {
  const [notas, setNotas] = useState<NotaDiario[]>([]);
  const [loading, setLoading] = useState(true);

  // Calendario: mes actual por defecto
  const [calDate, setCalDate] = useState(new Date());
  const [diaSeleccionado, setDiaSeleccionado] = useState<string>(formatISO(new Date()));

  // Formulario de nota
  const [showForm, setShowForm] = useState(false);
  const [contenido, setContenido] = useState('');
  const [miPuesto, setMiPuesto] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Modal de PIN
  const [showPinModal, setShowPinModal] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  const year = calDate.getFullYear();
  const month = calDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();
  const todayISO = formatISO(new Date());
  const calendarCells: { date: Date | null; iso: string | null }[] = [];
  for (let i = 0; i < startOffset; i++) calendarCells.push({ date: null, iso: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    calendarCells.push({ date, iso: formatISO(date) });
  }
  const notasByDate: Record<string, number> = {};
  for (const n of notas) { if (n.fecha) notasByDate[n.fecha] = (notasByDate[n.fecha] ?? 0) + 1; }
  const prevMonth = () => setCalDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCalDate(new Date(year, month + 1, 1));
  const goToday = () => { setCalDate(new Date()); setDiaSeleccionado(todayISO); };

  // Notas del día seleccionado
  const notasDelDia = notas
    .filter((n) => n.fecha === diaSeleccionado)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  // Cargar mi puesto (para mostrarlo en el formulario)
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const uid = session?.user?.id ?? null;
      if (!uid) return;
      supabase
        .from('empleados')
        .select('puesto')
        .eq('user_id', uid)
        .maybeSingle()
        .then(({ data }) => {
          const puesto = (data as { puesto: string | null } | null)?.puesto ?? '';
          if (puesto) { setMiPuesto(puesto); return; }
          supabase
            .from('user_profiles')
            .select('profesion')
            .eq('id', uid)
            .maybeSingle()
            .then(({ data: prof }) => {
              setMiPuesto((prof as { profesion: string | null } | null)?.profesion ?? '');
            });
        });
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('crm_diario_notas')
      .select('id, fecha, puesto, contenido, autor_nombre, created_at')
      .eq('usuario_servicio_id', usuarioId)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) {
      console.error('CRM diario: no se pudieron cargar las notas', error);
      setNotas([]);
    } else {
      setNotas((data ?? []) as NotaDiario[]);
    }
    setLoading(false);
  }, [usuarioId]);

  useEffect(() => { load(); }, [load]);

  function openForm() {
    setContenido('');
    setFormError('');
    setShowForm(true);
  }

  function requestSave() {
    if (!contenido.trim()) { setFormError('Escribe el contenido de la nota.'); return; }
    setFormError('');
    setPin('');
    setPinError('');
    setShowPinModal(true);
  }

  function mapPinError(code: string): string {
    if (code === 'PIN_REQUIRED') return 'Introduce tu PIN para guardar la nota.';
    if (code === 'PIN_INVALID') return 'El PIN no es válido para tu usuario.';
    if (code === 'NOT_AUTHORIZED') return 'No tienes permiso para realizar esta acción.';
    if (code === 'CONTENIDO_REQUIRED') return 'Escribe el contenido de la nota.';
    if (code === 'RESIDENT_NOT_FOUND') return 'No se ha encontrado el residente.';
    return 'No se pudo guardar la nota.';
  }

  async function confirmSaveWithPin() {
    if (!pin.trim()) { setPinError('Introduce tu PIN para guardar la nota.'); return; }
    setPinSaving(true);
    setPinError('');
    const { data, error } = await supabase.rpc('crm_crear_nota_diario', {
      p_usuario_servicio_id: usuarioId,
      p_fecha: diaSeleccionado,
      p_contenido: contenido.trim(),
      p_pin: pin.trim(),
    });
    const result = (data as { success: boolean; error_code: string | null }[] | null)?.[0] ?? null;
    if (error || !result?.success) {
      console.error('CRM diario: guardado de nota fallido', error);
      setPinError(mapPinError(result?.error_code ?? ''));
      setPinSaving(false);
      return;
    }
    setShowPinModal(false);
    setShowForm(false);
    setPin('');
    setContenido('');
    setPinSaving(false);
    await load();
  }

  const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
  const inputStyle = { border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

  return (
    <div className="rounded-2xl p-5" style={cardStyle}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>Diario de {usuarioNombre}</h3>
          <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>
            Anotaciones del día, visibles para todos los usuarios. Guardar requiere tu PIN.
          </p>
        </div>
        <button onClick={openForm}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all"
          style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
          <Plus size={12} />Nueva nota
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(260px,320px)_1fr] gap-5">
        {/* ================= Calendario (izquierda) ================= */}
        <div className="rounded-xl p-3" style={{ border: '1px solid #E2E8F0', alignSelf: 'start' }}>
          <div className="flex items-center justify-between mb-2">
            <button onClick={prevMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronLeft size={14} /></button>
            <span className="text-xs font-semibold" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</span>
            <button onClick={nextMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronRight size={14} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {DAY_NAMES.map((d) => <div key={d} className="text-center text-[10px] font-medium" style={{ color: '#94A3B8' }}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((c, i) => {
              if (!c.iso) return <div key={i} />;
              const isToday = c.iso === todayISO;
              const isSelected = c.iso === diaSeleccionado;
              const count = notasByDate[c.iso] ?? 0;
              return (
                <button key={i} onClick={() => setDiaSeleccionado(c.iso!)}
                  className="relative aspect-square rounded-lg text-[11px] font-medium cursor-pointer transition-all flex items-center justify-center"
                  style={{
                    backgroundColor: isSelected ? '#0369A1' : isToday ? '#F0F9FF' : 'transparent',
                    color: isSelected ? '#FFFFFF' : isToday ? '#0369A1' : '#475569',
                    border: isToday && !isSelected ? '1px solid #BAE6FD' : '1px solid transparent',
                  }}>
                  {c.date?.getDate()}
                  {count > 0 && (
                    <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: isSelected ? '#FFFFFF' : '#0369A1' }} />
                  )}
                </button>
              );
            })}
          </div>
          <button onClick={goToday} className="mt-2 w-full py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
            style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Hoy</button>
        </div>

        {/* ================= Notas del día (derecha) ================= */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold" style={{ color: '#0F172A' }}>
              {diaSeleccionado === todayISO ? 'Hoy' : formatDisplay(diaSeleccionado)}
            </h4>
            <span className="text-xs" style={{ color: '#94A3B8' }}>
              {notasDelDia.length} nota{notasDelDia.length !== 1 ? 's' : ''}
            </span>
          </div>
          {loading ? (
            <div className="text-center py-10"><Clock size={18} className="mx-auto mb-2 animate-spin" style={{ color: '#0369A1' }} /></div>
          ) : notasDelDia.length === 0 ? (
            <div className="text-center py-10 rounded-xl" style={{ border: '1px dashed #E2E8F0' }}>
              <BookOpen size={24} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} />
              <p className="text-sm" style={{ color: '#94A3B8' }}>No hay anotaciones para este día</p>
            </div>
          ) : (
            <div className="space-y-2">
              {notasDelDia.map((n) => (
                <div key={n.id} className="rounded-lg p-3" style={{ border: '1px solid #F1F5F9', backgroundColor: '#F8FAFC' }}>
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    {n.puesto && (
                      <span className="text-[11px] px-2 py-0.5 rounded-md font-medium" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}>
                        {n.puesto}
                      </span>
                    )}
                    {n.autor_nombre && <span className="text-xs" style={{ color: '#94A3B8' }}>{n.autor_nombre}</span>}
                    <span className="text-[11px] ml-auto" style={{ color: '#CBD5E1' }}>
                      {new Date(n.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-sm" style={{ color: '#1E293B', lineHeight: 1.5 }}>{n.contenido}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ================= Formulario nueva nota ================= */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-2xl p-6" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Nueva anotación</h3>
                <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>{usuarioNombre} — {formatDisplay(diaSeleccionado)}</p>
              </div>
              <button onClick={() => setShowForm(false)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><Calendar size={14} /></button>
            </div>
            <div className="space-y-4">
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD' }}>
                <User size={14} style={{ color: '#0369A1' }} />
                <span className="text-xs" style={{ color: '#0369A1' }}>
                  Puesto de trabajo: <strong>{miPuesto || 'No configurado'}</strong> (se guarda automáticamente)
                </span>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Nota *</label>
                <textarea value={contenido} onChange={(e) => setContenido(e.target.value)} rows={4}
                  className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle}
                  placeholder="Escribe la anotación del día..." />
              </div>
              {formError && <p className="text-xs" style={{ color: '#DC2626' }}>{formError}</p>}
              <div className="flex gap-2">
                <button onClick={requestSave} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
                  Continuar
                </button>
                <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>Cancelar</button>
              </div>
              <p className="text-xs" style={{ color: '#94A3B8' }}>Para guardar se pedirá tu PIN de seguridad.</p>
            </div>
          </div>
        </div>
      )}

      {/* ================= Modal PIN ================= */}
      {showPinModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(3px)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#FFF7ED' }}><KeyRound size={18} style={{ color: '#C2410C' }} /></div>
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar con PIN</h3>
                <p className="text-sm mt-1" style={{ color: '#475569' }}>Introduce tu PIN para guardar la anotación de {formatDisplay(diaSeleccionado)}.</p></div>
            </div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label>
            <input autoFocus type="password" inputMode="numeric" maxLength={12} value={pin} onChange={(event) => setPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') confirmSaveWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />
            {pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setShowPinModal(false); setPin(''); setPinError(''); }} disabled={pinSaving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={confirmSaveWithPin} disabled={pinSaving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}><KeyRound size={14} /> {pinSaving ? 'Guardando...' : 'Guardar nota'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
