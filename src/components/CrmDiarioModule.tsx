import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import {
  Plus, KeyRound, Clock, Calendar, ChevronLeft, ChevronRight, BookOpen, User, X, Building2, Printer,
} from 'lucide-react';

interface NotaDiario {
  id: string;
  fecha: string;
  puesto: string;
  contenido: string;
  autor_nombre: string | null;
  centro_id: string | null;
  created_at: string;
  tipo: string;
}

interface NotaFirma {
  id: string;
  nota_id: string;
  autor_nombre: string;
}

interface CentroOption {
  id: string;
  nombre: string;
}

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const TIPO_OPTIONS = [
  { value: '', label: 'Todas' },
  { value: 'Varios', label: 'Varios' },
  { value: 'Comportamiento', label: 'Comportamiento' },
  { value: 'Actividad interna', label: 'Actividad interna' },
  { value: 'Actividad externa', label: 'Actividad externa' },
  { value: 'Enfermería', label: 'Enfermería' },
] as const;

type TipoAnotacion = Exclude<(typeof TIPO_OPTIONS)[number]['value'], ''>;
const TIPOS_ANOTACION: TipoAnotacion[] = ['Varios', 'Comportamiento', 'Actividad interna', 'Actividad externa', 'Enfermería'];

function formatISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDisplay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export default function CrmDiarioModule() {
  const [notas, setNotas] = useState<NotaDiario[]>([]);
  const [loading, setLoading] = useState(true);
  const [calDate, setCalDate] = useState(new Date());
  const [diaSeleccionado, setDiaSeleccionado] = useState(formatISO(new Date()));
  const [showForm, setShowForm] = useState(false);
  const [contenidosPorTipo, setContenidosPorTipo] = useState<Record<TipoAnotacion, string>>({
    Varios: '',
    Comportamiento: '',
    'Actividad interna': '',
    'Actividad externa': '',
    Enfermería: '',
  });
  const [miPuesto, setMiPuesto] = useState('');
  const [formError, setFormError] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [centros, setCentros] = useState<CentroOption[]>([]);
  const [misCentroIds, setMisCentroIds] = useState<string[]>([]);
  const [filtroCentro, setFiltroCentro] = useState('');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [centroElegido, setCentroElegido] = useState('');
  const [tipoElegido, setTipoElegido] = useState<TipoAnotacion>('Varios');
  const [firmas, setFirmas] = useState<NotaFirma[]>([]);
  const [signingNotaId, setSigningNotaId] = useState<string | null>(null);

  const year = calDate.getFullYear();
  const month = calDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();
  const todayISO = formatISO(new Date());
  const calendarCells: { date: Date | null; iso: string | null }[] = [];

  for (let index = 0; index < startOffset; index += 1) calendarCells.push({ date: null, iso: null });
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    calendarCells.push({ date, iso: formatISO(date) });
  }

  const notasVisibles = filtroCentro
    ? notas.filter((nota) => nota.centro_id === filtroCentro)
    : notas;

  const notasByDate: Record<string, number> = {};
  for (const nota of notasVisibles) {
    notasByDate[nota.fecha] = (notasByDate[nota.fecha] ?? 0) + 1;
  }

  const notasDelDiaSinTipo = notasVisibles
    .filter((nota) => nota.fecha === diaSeleccionado);

  const notasDelDiaPorTipo: Record<string, number> = {};
  for (const nota of notasDelDiaSinTipo) {
    const tipo = nota.tipo || 'Varios';
    notasDelDiaPorTipo[tipo] = (notasDelDiaPorTipo[tipo] ?? 0) + 1;
  }

  const notasDelDia = notasDelDiaSinTipo
    .filter((nota) => !filtroTipo || (nota.tipo || 'Varios') === filtroTipo)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const notasDelDiaParaImprimir = [...notasDelDiaSinTipo]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('crm_diario_general_notas')
      .select('id, fecha, puesto, contenido, autor_nombre, centro_id, created_at, tipo')
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      console.error('CRM diario general: no se pudieron cargar las notas', error);
      setNotas([]);
    } else {
      setNotas((data ?? []) as NotaDiario[]);
    }
    setLoading(false);

    const { data: firmasData, error: firmasError } = await supabase
      .from('crm_diario_general_nota_firmas')
      .select('id, nota_id, autor_nombre');
    if (firmasError) {
      console.error('CRM diario general: no se pudieron cargar las firmas', firmasError);
      setFirmas([]);
    } else {
      setFirmas((firmasData ?? []) as NotaFirma[]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;

    async function loadPuesto(): Promise<void> {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) return;

      const { data: empleado, error: empleadoError } = await supabase
        .from('empleados')
        .select('puesto')
        .eq('user_id', userId)
        .maybeSingle();
      if (empleadoError) console.error('CRM diario general: no se pudo cargar el puesto', empleadoError);

      const puesto = (empleado as { puesto: string | null } | null)?.puesto?.trim() ?? '';
      if (puesto) {
        if (!cancelled) setMiPuesto(puesto);
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from('user_profiles')
        .select('profesion')
        .eq('id', userId)
        .maybeSingle();
      if (profileError) console.error('CRM diario general: no se pudo cargar la profesión', profileError);
      if (!cancelled) setMiPuesto((profile as { profesion: string | null } | null)?.profesion?.trim() ?? '');
    }

    loadPuesto();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadCentros(): Promise<void> {
      const [{ data: todos }, { data: sessionData }] = await Promise.all([
        supabase.from('centros').select('id, nombre').order('nombre'),
        supabase.auth.getSession(),
      ]);
      const userId = sessionData.session?.user?.id;

      let asignados: string[] = [];
      if (userId) {
        const { data: asignaciones, error } = await supabase
          .from('crm_usuario_centros')
          .select('centro_id')
          .eq('user_id', userId);
        if (error) console.error('CRM diario general: no se pudieron cargar los centros asignados', error);
        asignados = ((asignaciones ?? []) as { centro_id: string }[]).map((row) => row.centro_id);
      }

      if (cancelled) return;
      setCentros((todos ?? []) as CentroOption[]);
      setMisCentroIds(asignados);
    }

    loadCentros();
    return () => { cancelled = true; };
  }, []);

  const centrosDisponibles = misCentroIds.length > 0
    ? centros.filter((centro) => misCentroIds.includes(centro.id))
    : centros;
  const nombreCentro = (centroId: string | null): string =>
    centros.find((centro) => centro.id === centroId)?.nombre ?? 'Sin centro';
  const centroParaGuardar = centroElegido || centrosDisponibles[0]?.id || '';
  const nombreCentroParaGuardar = centrosDisponibles.find((centro) => centro.id === centroParaGuardar)?.nombre ?? '';
  const firmasDeNota = (notaId: string): NotaFirma[] =>
    firmas.filter((firma) => firma.nota_id === notaId);

  const prevMonth = () => setCalDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCalDate(new Date(year, month + 1, 1));
  const goToday = () => {
    setCalDate(new Date());
    setDiaSeleccionado(todayISO);
  };

  function openForm(): void {
    setContenidosPorTipo({
      Varios: '',
      Comportamiento: '',
      'Actividad interna': '',
      'Actividad externa': '',
      Enfermería: '',
    });
    setCentroElegido('');
    setTipoElegido('Varios');
    setFormError('');
    setShowForm(true);
  }

  function actualizarContenido(tipo: TipoAnotacion, valor: string): void {
    setContenidosPorTipo((prev) => ({ ...prev, [tipo]: valor }));
  }

  function requestSave(): void {
    const tiposConContenido = TIPOS_ANOTACION.filter((tipo) => contenidosPorTipo[tipo].trim());
    if (tiposConContenido.length === 0) {
      setFormError('Escribe al menos una anotación.');
      return;
    }
    if (!centroParaGuardar) {
      setFormError('Selecciona el centro donde guardar las anotaciones.');
      return;
    }
    setFormError('');
    setPin('');
    setPinError('');
    setShowPinModal(true);
  }

  function mapPinError(code: string): string {
    if (code === 'PIN_REQUIRED') return 'Introduce tu PIN para guardar la anotación.';
    if (code === 'PIN_INVALID') return 'El PIN no corresponde a ninguna persona activa.';
    if (code === 'NOT_AUTHORIZED') return 'No tienes permiso para realizar esta acción.';
    if (code === 'CONTENIDO_REQUIRED') return 'Escribe el contenido de la anotación.';
    if (code === 'FECHA_REQUIRED') return 'Selecciona una fecha para la anotación.';
    if (code === 'CENTRO_REQUIRED') return 'Selecciona el centro donde guardar la anotación.';
    if (code === 'CENTRO_INVALID') return 'No tienes permiso para guardar anotaciones en ese centro.';
    if (code === 'TIPO_REQUIRED') return 'Selecciona el tipo de anotación.';
    if (code === 'TIPO_INVALID') return 'El tipo de anotación no es válido.';
    if (code === 'NOTA_INVALID') return 'La anotación ya no está disponible.';
    if (code === 'AUTOR_ORIGINAL') return 'El autor original ya aparece en esta anotación.';
    if (code === 'DUPLICADO') return 'Ya has añadido tu firma a esta anotación.';
    return 'No se pudo guardar la anotación.';
  }

  function imprimirDia(): void {
    window.print();
  }

  function requestFirmar(notaId: string): void {
    setSigningNotaId(notaId);
    setPin('');
    setPinError('');
    setShowPinModal(true);
  }

  async function confirmSaveWithPin(): Promise<void> {
    const firmando = signingNotaId !== null;
    if (!pin.trim()) {
      setPinError(firmando ? 'Introduce el PIN de la persona que firma.' : 'Introduce tu PIN para guardar la anotación.');
      return;
    }

    setPinSaving(true);
    setPinError('');

    if (firmando && signingNotaId) {
      const { data: firmaData, error: firmaError } = await supabase.rpc('crm_firmar_nota_diario', {
        p_nota_id: signingNotaId,
        p_pin: pin.trim(),
      });
      const firmaResult = (firmaData as { success: boolean; error_code: string | null }[] | null)?.[0] ?? null;

      if (firmaError || !firmaResult?.success) {
        console.error('CRM diario general: firma de nota fallida', firmaError);
        setPinError(mapPinError(firmaResult?.error_code ?? ''));
        setPinSaving(false);
        return;
      }

      setShowPinModal(false);
      setSigningNotaId(null);
      setPin('');
      setPinSaving(false);
      await load();
      return;
    }

    const tiposParaGuardar = TIPOS_ANOTACION.filter((tipo) => contenidosPorTipo[tipo].trim());
    const contenidosParaGuardar = tiposParaGuardar.map((tipo) => contenidosPorTipo[tipo].trim());
    const { data, error } = await supabase.rpc('crm_crear_notas_diario_generico', {
      p_fecha: diaSeleccionado,
      p_pin: pin.trim(),
      p_centro_id: centroParaGuardar,
      p_tipos: tiposParaGuardar,
      p_contenidos: contenidosParaGuardar,
    });
    const result = (data as { success: boolean; error_code: string | null }[] | null)?.[0] ?? null;

    if (error || !result?.success) {
      console.error('CRM diario general: guardado de nota fallido', error);
      setPinError(mapPinError(result?.error_code ?? ''));
      setPinSaving(false);
      return;
    }

    setShowPinModal(false);
    setShowForm(false);
    setSigningNotaId(null);
    setPin('');
    setContenidosPorTipo({
      Varios: '',
      Comportamiento: '',
      'Actividad interna': '',
      'Actividad externa': '',
      Enfermería: '',
    });
    setPinSaving(false);
    await load();
  }

  const cantidadParaGuardar = TIPOS_ANOTACION.filter((tipo) => contenidosPorTipo[tipo].trim()).length;
  const cardStyle = { backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' } as const;
  const inputStyle = { border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' } as const;

  return (
    <>
    <div className="rounded-2xl p-5 print:hidden" style={cardStyle}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-sm" style={{ color: '#0F172A' }}>Diario general</h3>
          <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>
            Anotaciones compartidas por fecha. Guardar requiere tu PIN.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={imprimirDia}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
            style={{ backgroundColor: '#F1F5F9', color: '#475569', border: '1px solid #E2E8F0' }}>
            <Printer size={13} />Imprimir día
          </button>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
            <Building2 size={13} style={{ color: '#64748B' }} />
            <select
              value={filtroCentro}
              onChange={(event) => setFiltroCentro(event.target.value)}
              className="bg-transparent text-xs font-medium outline-none cursor-pointer"
              style={{ color: '#0F172A' }}>
              <option value="">Todos los centros</option>
              {centrosDisponibles.map((centro) => (
                <option key={centro.id} value={centro.id}>{centro.nombre}</option>
              ))}
            </select>
          </div>
          <button onClick={openForm}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all"
            style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
            <Plus size={12} />Nueva anotación
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(260px,320px)_1fr] gap-5">
        <div className="rounded-xl p-3" style={{ border: '1px solid #E2E8F0', alignSelf: 'start' }}>
          <div className="flex items-center justify-between mb-2">
            <button onClick={prevMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronLeft size={14} /></button>
            <span className="text-xs font-semibold" style={{ color: '#0F172A' }}>{MONTH_NAMES[month]} {year}</span>
            <button onClick={nextMonth} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}><ChevronRight size={14} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {DAY_NAMES.map((dayName) => <div key={dayName} className="text-center text-[10px] font-medium" style={{ color: '#94A3B8' }}>{dayName}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, index) => {
              if (!cell.iso) return <div key={index} />;
              const isToday = cell.iso === todayISO;
              const isSelected = cell.iso === diaSeleccionado;
              const count = notasByDate[cell.iso] ?? 0;
              return (
                <button key={index} onClick={() => setDiaSeleccionado(cell.iso as string)}
                  className="relative aspect-square rounded-lg text-[11px] font-medium cursor-pointer transition-all flex items-center justify-center"
                  style={{
                    backgroundColor: isSelected ? '#0369A1' : isToday ? '#F0F9FF' : 'transparent',
                    color: isSelected ? '#FFFFFF' : isToday ? '#0369A1' : '#475569',
                    border: isToday && !isSelected ? '1px solid #BAE6FD' : '1px solid transparent',
                  }}>
                  {cell.date?.getDate()}
                  {count > 0 && <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: isSelected ? '#FFFFFF' : '#0369A1' }} />}
                </button>
              );
            })}
          </div>
          <button onClick={goToday} className="mt-2 w-full py-1.5 rounded-lg text-[11px] font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Hoy</button>
        </div>

        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold" style={{ color: '#0F172A' }}>{diaSeleccionado === todayISO ? 'Hoy' : formatDisplay(diaSeleccionado)}</h4>
            <span className="text-xs" style={{ color: '#94A3B8' }}>{notasDelDia.length} anotación{notasDelDia.length !== 1 ? 'es' : ''}</span>
          </div>
          <div className="flex flex-wrap gap-2 mb-4">
            {TIPO_OPTIONS.map((option) => {
              const count = option.value ? notasDelDiaPorTipo[option.value] ?? 0 : notasDelDiaSinTipo.length;
              const isActive = filtroTipo === option.value;
              return (
                <button
                  key={option.value || 'todas'}
                  onClick={() => setFiltroTipo(option.value)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isActive ? '#E0F2FE' : '#F8FAFC',
                    color: isActive ? '#0369A1' : '#64748B',
                    border: isActive ? '1px solid #7DD3FC' : '1px solid #E2E8F0',
                  }}>
                  {option.label}
                  {count > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center text-[10px] font-bold" style={{ backgroundColor: isActive ? '#0369A1' : '#CBD5E1', color: isActive ? '#FFFFFF' : '#475569' }}>{count}</span>}
                </button>
              );
            })}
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
              {notasDelDia.map((nota) => (
                <div key={nota.id} className="rounded-lg p-3" style={{ border: '1px solid #F1F5F9', backgroundColor: '#F8FAFC' }}>
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span className="text-[11px] px-2 py-0.5 rounded-md font-medium" style={{ backgroundColor: '#F0FDF4', color: '#15803D' }}>{nota.tipo || 'Varios'}</span>
                    {nota.puesto && <span className="text-[11px] px-2 py-0.5 rounded-md font-medium" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}>{nota.puesto}</span>}
                    <span className="text-[11px] px-2 py-0.5 rounded-md font-medium" style={{ backgroundColor: '#ECFDF5', color: '#047857' }}>{nombreCentro(nota.centro_id)}</span>
                    {nota.autor_nombre && <span className="text-xs" style={{ color: '#94A3B8' }}>{nota.autor_nombre}</span>}
                    <button
                      onClick={() => requestFirmar(nota.id)}
                      className="text-[11px] px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors hover:opacity-80"
                      style={{ backgroundColor: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' }}>
                      + Añadir asignación
                    </button>
                    {firmasDeNota(nota.id).length > 0 && (
                      <span className="text-xs" style={{ color: '#64748B' }}>
                        También: {firmasDeNota(nota.id).map((firma) => firma.autor_nombre || 'Firmante').join(', ')}
                      </span>
                    )}
                    <span className="text-[11px] ml-auto" style={{ color: '#CBD5E1' }}>{new Date(nota.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap break-words" style={{ color: '#1E293B', lineHeight: 1.5 }}>{nota.contenido}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-2xl p-6" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Nueva anotación</h3>
                <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>Diario general — {formatDisplay(diaSeleccionado)}</p>
              </div>
              <button onClick={() => setShowForm(false)} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><X size={14} /></button>
            </div>
            <div className="space-y-4">
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD' }}>
                <User size={14} style={{ color: '#0369A1' }} />
                <span className="text-xs" style={{ color: '#0369A1' }}>Puesto de trabajo: <strong>{miPuesto || 'No configurado'}</strong> (se guarda automáticamente)</span>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Tipo de anotación *</label>
                <div className="grid grid-cols-2 gap-2">
                  {TIPO_OPTIONS.filter((option) => option.value).map((option) => {
                    const isSelected = tipoElegido === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setTipoElegido(option.value as TipoAnotacion)}
                        className="px-3 py-2 rounded-lg text-xs font-medium text-left cursor-pointer transition-colors"
                        style={{
                          backgroundColor: isSelected ? '#15803D' : '#F8FAFC',
                          color: isSelected ? '#FFFFFF' : '#475569',
                          border: isSelected ? '1px solid #15803D' : '1px solid #E2E8F0',
                        }}>
                        <span>{option.label}</span>
                        {contenidosPorTipo[option.value as TipoAnotacion]?.trim() && <span className="text-[10px] font-semibold" style={{ color: isSelected ? '#DCFCE7' : '#15803D' }}>Con texto</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              {centrosDisponibles.length > 1 ? (
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Centro *</label>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={inputStyle}>
                    <Building2 size={14} style={{ color: '#64748B' }} />
                    <select
                      value={centroParaGuardar}
                      onChange={(event) => setCentroElegido(event.target.value)}
                      className="w-full bg-transparent text-sm outline-none cursor-pointer"
                      style={{ color: '#0F172A' }}>
                      {centrosDisponibles.map((centro) => (
                        <option key={centro.id} value={centro.id}>{centro.nombre}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                  <Building2 size={14} style={{ color: '#64748B' }} />
                  <span className="text-xs" style={{ color: '#475569' }}>Centro: <strong>{nombreCentroParaGuardar || 'No configurado'}</strong></span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: '#475569' }}>Anotación *</label>
                <textarea value={contenidosPorTipo[tipoElegido]} onChange={(event) => actualizarContenido(tipoElegido, event.target.value)} rows={4} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-none" style={inputStyle} placeholder={`Escribe la anotación de ${tipoElegido.toLowerCase()}...`} />
              </div>
              {formError && <p className="text-xs" style={{ color: '#DC2626' }}>{formError}</p>}
              <div className="flex gap-2">
                <button onClick={requestSave} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>Continuar</button>
                <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer hover:bg-slate-100" style={{ color: '#64748B' }}>Cancelar</button>
              </div>
              <p className="text-xs" style={{ color: '#94A3B8' }}>{cantidadParaGuardar > 0 ? `${cantidadParaGuardar} tipo${cantidadParaGuardar !== 1 ? 's' : ''} preparado${cantidadParaGuardar !== 1 ? 's' : ''}. ` : ''}Al guardar se pedirá una sola vez tu PIN de seguridad.</p>
            </div>
          </div>
        </div>
      )}

      {showPinModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(3px)' }}>
          <div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#FFF7ED' }}><KeyRound size={18} style={{ color: '#C2410C' }} /></div>
              <div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Confirmar con PIN</h3><p className="text-sm mt-1" style={{ color: '#475569' }}>{signingNotaId ? 'Introduce el PIN de la persona que firma para añadirla a la anotación.' : `Introduce tu PIN para guardar ${cantidadParaGuardar > 1 ? `${cantidadParaGuardar} anotaciones` : 'la anotación'} del ${formatDisplay(diaSeleccionado)}.`}</p></div>
            </div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de seguridad</label>
            <input autoFocus type="password" inputMode="numeric" maxLength={12} value={pin} onChange={(event) => setPin(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') confirmSaveWithPin(); }} className="w-full px-3 py-2.5 rounded-lg text-sm outline-none tracking-[0.25em]" style={{ border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A' }} />
            {pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setShowPinModal(false); setSigningNotaId(null); setPin(''); setPinError(''); }} disabled={pinSaving} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
              <button onClick={confirmSaveWithPin} disabled={pinSaving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}><KeyRound size={14} /> {pinSaving ? 'Guardando...' : signingNotaId ? 'Añadir firma' : cantidadParaGuardar > 1 ? 'Guardar anotaciones' : 'Guardar anotación'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
    <div id="diario-general-print" className="hidden print:block p-8" style={{ color: '#0F172A', backgroundColor: '#FFFFFF' }}>
      <div className="mb-6" style={{ borderBottom: '2px solid #0F172A', paddingBottom: '16px' }}>
        <h1 className="text-2xl font-bold">Diario general</h1>
        <p className="mt-1 text-sm" style={{ color: '#475569' }}>
          Fecha: {formatDisplay(diaSeleccionado)} · Centro: {filtroCentro ? nombreCentro(filtroCentro) : 'Todos los centros'}
        </p>
      </div>
      {TIPO_OPTIONS.filter((option) => option.value).map((option) => {
        const notasTipo = notasDelDiaParaImprimir.filter((nota) => (nota.tipo || 'Varios') === option.value);
        if (notasTipo.length === 0) return null;
        return (
          <section key={option.value} className="mb-6">
            <h2 className="mb-3 text-base font-bold" style={{ color: '#15803D' }}>{option.label} ({notasTipo.length})</h2>
            <div className="space-y-3">
              {notasTipo.map((nota) => (
                <article key={nota.id} className="rounded-lg p-3" style={{ border: '1px solid #CBD5E1' }}>
                  <div className="flex flex-wrap gap-3 text-xs" style={{ color: '#475569' }}>
                    <strong>{nombreCentro(nota.centro_id)}</strong>
                    {nota.puesto && <span>Puesto: {nota.puesto}</span>}
                    {nota.autor_nombre && <span>Autor: {nota.autor_nombre}</span>}
                    {firmasDeNota(nota.id).length > 0 && <span>También: {firmasDeNota(nota.id).map((firma) => firma.autor_nombre || 'Firmante').join(', ')}</span>}
                    <span>Hora: {new Date(nota.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="mt-2 text-sm whitespace-pre-wrap break-words" style={{ lineHeight: 1.5 }}>{nota.contenido}</p>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {notasDelDiaParaImprimir.length === 0 && <p className="text-sm" style={{ color: '#64748B' }}>No hay anotaciones para este día.</p>}
    </div>
    </>
  );
}
