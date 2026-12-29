import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../supabaseClient';
import { ChevronLeft, ChevronDown, ChevronRight, Loader2, AlertCircle, Sun, Sunset, Moon, Building2, User, AlertTriangle, Printer, ScanLine, CheckSquare } from 'lucide-react';
import type { Medicacion, Pauta } from './CrmTratamientosModule';
import CrmMedicacionTomaRow, { CrmTomaRegistradaItem, type TomaRegistro } from './CrmMedicacionTomaRow';
import CrmRescateModal, { type ResidenteOption } from './CrmRescateModal';
import CrmQrImpresionTurnoModal, { type EntradaQr } from './CrmQrImpresionTurnoModal';
import CrmQrLectorModal, { type ResultadoLectura } from './CrmQrLectorModal';

interface TratamientoDiario {
  id: string;
  nombre: string;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  estado: 'en_proceso' | 'finalizado';
  usuario_servicio_id: string;
  usuarios_servicios: {
    nombre: string;
    apellidos: string | null;
    activo: boolean | null;
    usuarios_servicios_centros: { centro_id: string }[] | null;
  } | null;
  crm_tratamiento_medicaciones: Medicacion[];
}

interface TomaDb {
  medicacion_id: string;
  tomada: boolean;
  anotacion: string;
  registrado_por_nombre: string;
  updated_at: string;
}

interface CentroOption { id: string; nombre: string; }

interface RescateDb {
  id: string;
  usuario_servicio_id: string;
  fecha_hora: string;
  metodo: string;
  medicacion: string;
  dosis: string;
  descripcion: string;
  registrado_por_nombre: string;
  usuarios_servicios: { nombre: string; apellidos: string | null } | null;
}

const METODO_LABEL: Record<string, string> = {
  quimico: 'Química',
  fuerza_fisica: 'Sujeciones',
  ambos: 'Química y sujeciones',
};

interface EntradaTurno {
  key: string;
  medicacionId: string;
  residente: string;
  tratamiento: string;
  medicacion: Medicacion;
}

interface RevisionTodas {
  residente: string;
  entradas: EntradaTurno[];
}

const TURNOS: { id: Pauta; label: string; Icon: typeof Sun; color: string; bg: string; border: string }[] = [
  { id: 'manana', label: 'Mañana', Icon: Sun, color: '#B45309', bg: '#FFFBEB', border: '#FDE68A' },
  { id: 'tarde', label: 'Tarde', Icon: Sunset, color: '#C2410C', bg: '#FFF7ED', border: '#FED7AA' },
  { id: 'noche', label: 'Noche', Icon: Moon, color: '#1E3A8A', bg: '#EFF6FF', border: '#BFDBFE' },
];

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfWeek(date: Date): Date {
  const lunes = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  return lunes;
}

function addDays(date: Date, dias: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + dias);
  return next;
}

function aplicaEnDia(tratamiento: TratamientoDiario, dia: string): boolean {
  const desdeOk = !tratamiento.fecha_inicio || tratamiento.fecha_inicio <= dia;
  const hastaOk = !tratamiento.fecha_fin || tratamiento.fecha_fin >= dia;
  return desdeOk && hastaOk;
}

export default function CrmTratamientosDiarioModule() {
  const [tratamientos, setTratamientos] = useState<TratamientoDiario[]>([]);
  const [centros, setCentros] = useState<CentroOption[]>([]);
  const [filterCentro, setFilterCentro] = useState('');
  const [filterResidente, setFilterResidente] = useState('');
  const [residentes, setResidentes] = useState<ResidenteOption[]>([]);
  const [rescates, setRescates] = useState<RescateDb[]>([]);
  const [showRescate, setShowRescate] = useState(false);
  const [tomas, setTomas] = useState<Record<string, TomaRegistro>>({});
  const [guardandoId, setGuardandoId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hoy] = useState(() => new Date());
  const [seleccionado, setSeleccionado] = useState(() => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()));
  const [qrTokens, setQrTokens] = useState<Record<string, string>>({});
  const [gruposAbiertos, setGruposAbiertos] = useState<Set<string>>(new Set());
  const [revisionTodas, setRevisionTodas] = useState<RevisionTodas | null>(null);
  const [revisionMarcas, setRevisionMarcas] = useState<Record<string, boolean>>({});
  const [revisionMotivos, setRevisionMotivos] = useState<Record<string, string>>({});
  const [revisionPaso, setRevisionPaso] = useState<'seleccion' | 'pin'>('seleccion');
  const [revisionPin, setRevisionPin] = useState('');
  const [guardandoRevision, setGuardandoRevision] = useState(false);
  const [turnoImprimir, setTurnoImprimir] = useState<Pauta | null>(null);
  const [lectorAbierto, setLectorAbierto] = useState(false);

  const semanaInicio = useMemo(() => startOfWeek(seleccionado), [seleccionado]);
  const diasSemana = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(semanaInicio, i)), [semanaInicio]);
  const diaIso = toIsoDate(seleccionado);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [tratRes, centrosRes] = await Promise.all([
      supabase
        .from('crm_tratamientos')
        .select('id, nombre, fecha_inicio, fecha_fin, estado, usuario_servicio_id, usuarios_servicios(nombre, apellidos, activo, usuarios_servicios_centros(centro_id)), crm_tratamiento_medicaciones(*)')
        .eq('estado', 'en_proceso'),
      supabase.from('centros').select('id, nombre').order('nombre'),
    ]);
    const { data: residentesData, error: residentesError } = await supabase.rpc('get_my_crm_pacientes');
    const residentesVisibles = ((residentesData ?? []) as { id: string; nombre: string; apellidos: string | null; activo: boolean }[])
      .filter((residente) => residente.activo !== false)
      .map(({ id, nombre, apellidos }) => ({ id, nombre, apellidos }));
    setResidentes(residentesVisibles);
    if (residentesError) {
      setError('No se pudieron cargar los residentes visibles.');
    }
    if (tratRes.error) {
      setError('No se pudieron cargar los tratamientos.');
      setTratamientos([]);
    } else {
      setTratamientos((tratRes.data ?? []) as unknown as TratamientoDiario[]);
    }
    setCentros((centrosRes.data ?? []) as CentroOption[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadRescates = useCallback(async () => {
    const [anio, mes, dia] = diaIso.split('-').map(Number);
    const inicio = new Date(anio, mes - 1, dia);
    const fin = new Date(anio, mes - 1, dia + 1);
    const { data, error: err } = await supabase
      .from('crm_rescates')
      .select('id, usuario_servicio_id, fecha_hora, metodo, medicacion, dosis, descripcion, registrado_por_nombre, usuarios_servicios(nombre, apellidos)')
      .gte('fecha_hora', inicio.toISOString())
      .lt('fecha_hora', fin.toISOString())
      .order('fecha_hora', { ascending: false });
    if (err) {
      setError('No se pudieron cargar los rescates.');
      setRescates([]);
      return;
    }
    setRescates((data ?? []) as unknown as RescateDb[]);
  }, [diaIso]);

  useEffect(() => {
    loadRescates();
  }, [loadRescates]);

  useEffect(() => {
    let cancelado = false;
    setTomas({});
    supabase
      .from('crm_tratamiento_tomas')
      .select('medicacion_id, tomada, anotacion, registrado_por_nombre, updated_at')
      .eq('fecha', diaIso)
      .then(({ data, error: err }) => {
        if (cancelado) return;
        if (err) {
          setError('No se pudieron cargar los registros de tomas.');
          return;
        }
        const mapa: Record<string, TomaRegistro> = {};
        for (const fila of (data ?? []) as TomaDb[]) {
          mapa[fila.medicacion_id] = {
            medicacionId: fila.medicacion_id,
            tomada: fila.tomada,
            anotacion: fila.anotacion ?? '',
            registradoPorNombre: fila.registrado_por_nombre ?? '',
            updatedAt: fila.updated_at,
          };
        }
        setTomas(mapa);
      });
    return () => { cancelado = true; };
  }, [diaIso]);

  const guardarToma = async (medicacionId: string, tomada: boolean, anotacion: string): Promise<boolean> => {
    setGuardandoId(medicacionId);
    setError('');
    const textoAnotacion = tomada ? '' : anotacion;
    const { data, error: err } = await supabase.rpc('crm_guardar_toma', {
      p_medicacion_id: medicacionId,
      p_fecha: diaIso,
      p_tomada: tomada,
      p_anotacion: textoAnotacion,
    });
    setGuardandoId(null);
    if (err) {
      console.error('Error al guardar la toma', err);
      setError(err.message === 'INYECTABLE_NO_AUTORIZADO'
        ? 'Esta medicación inyectable solo puede marcarla como administrada personal de enfermería o medicina.'
        : 'No se pudo guardar el registro. Inténtalo de nuevo.');
      return false;
    }
    const resultado = (data as { out_autorizado_por: string; out_updated_at: string }[] | null)?.[0];
    setTomas((prev) => ({
      ...prev,
      [medicacionId]: { medicacionId, tomada, anotacion: textoAnotacion, registradoPorNombre: resultado?.out_autorizado_por ?? 'Usuario', updatedAt: resultado?.out_updated_at ?? new Date().toISOString() },
    }));
    return true;
  };

  const cargarQrTokens = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('asegurar_qr_tokens');
    if (!err && data) {
      const mapa: Record<string, string> = {};
      for (const fila of data as { out_medicacion_id: string; out_token: string }[]) {
        mapa[fila.out_medicacion_id] = fila.out_token;
      }
      setQrTokens(mapa);
    }
  }, []);

  useEffect(() => { cargarQrTokens(); }, [cargarQrTokens]);

  const entradasPorTurno = useMemo(() => {
    const grupos: Record<Pauta, EntradaTurno[]> = { manana: [], tarde: [], noche: [] };
    for (const t of tratamientos) {
      if (!t.usuarios_servicios || t.usuarios_servicios.activo === false) continue;
      if (!aplicaEnDia(t, diaIso)) continue;
      const centrosResidente = (t.usuarios_servicios.usuarios_servicios_centros ?? []).map((c) => c.centro_id);
      if (filterCentro && !centrosResidente.includes(filterCentro)) continue;
      if (filterResidente && t.usuario_servicio_id !== filterResidente) continue;
      const residente = `${t.usuarios_servicios.nombre} ${t.usuarios_servicios.apellidos ?? ''}`.trim();
      for (const med of t.crm_tratamiento_medicaciones) {
        grupos[med.pauta].push({ key: `${t.id}-${med.id}`, medicacionId: med.id, residente, tratamiento: t.nombre, medicacion: med });
      }
    }
    for (const turno of TURNOS) {
      grupos[turno.id].sort((a, b) => a.residente.localeCompare(b.residente) || a.medicacion.orden - b.medicacion.orden);
    }
    return grupos;
  }, [tratamientos, diaIso, filterCentro, filterResidente]);

  const entradasQrPorTurno = useMemo(() => {
    const grupos: Record<Pauta, EntradaQr[]> = { manana: [], tarde: [], noche: [] };
    for (const turno of TURNOS) {
      grupos[turno.id] = entradasPorTurno[turno.id].map((e) => ({
        medicacionId: e.medicacionId,
        token: qrTokens[e.medicacionId] ?? null,
        residente: e.residente,
        tratamiento: e.tratamiento,
        medicacion: e.medicacion,
      }));
    }
    return grupos;
  }, [entradasPorTurno, qrTokens]);

  const pendientesAgrupados = useMemo(() => {
    const grupos: Record<Pauta, { residente: string; entradas: EntradaTurno[] }[]> = { manana: [], tarde: [], noche: [] };
    for (const turno of TURNOS) {
      const mapa = new Map<string, EntradaTurno[]>();
      for (const e of entradasPorTurno[turno.id]) {
        if (tomas[e.medicacionId]) continue;
        const lista = mapa.get(e.residente) ?? [];
        lista.push(e);
        mapa.set(e.residente, lista);
      }
      grupos[turno.id] = Array.from(mapa.entries())
        .map(([residente, entradas]) => ({ residente, entradas }))
        .sort((a, b) => a.residente.localeCompare(b.residente, 'es'));
    }
    return grupos;
  }, [entradasPorTurno, tomas]);

  const toggleGrupo = (key: string) => {
    setGruposAbiertos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const abrirRevisionTodas = (entradas: EntradaTurno[]) => {
    setRevisionTodas({ residente: entradas[0]?.residente ?? 'Residente', entradas });
    setRevisionMarcas(Object.fromEntries(entradas.map((entrada) => [entrada.medicacionId, true])));
    setRevisionMotivos({});
    setRevisionPaso('seleccion');
    setRevisionPin('');
    setError('');
  };

  const cambiarRevisionMarca = (medicacionId: string, tomada: boolean) => {
    setRevisionMarcas((prev) => ({ ...prev, [medicacionId]: tomada }));
    if (tomada) {
      setRevisionMotivos((prev) => {
        const next = { ...prev };
        delete next[medicacionId];
        return next;
      });
    }
  };

  const pasarAPasoPin = () => {
    if (!revisionTodas) return;
    const sinMotivo = revisionTodas.entradas.find((entrada) => !revisionMarcas[entrada.medicacionId] && !(revisionMotivos[entrada.medicacionId] ?? '').trim());
    if (sinMotivo) {
      setError(`Escribe el motivo de no tomar ${sinMotivo.medicacion.nombre}.`);
      return;
    }
    setError('');
    setRevisionPaso('pin');
  };

  const confirmarRevisionConPin = async () => {
    if (!revisionTodas) return;
    if (!revisionPin.trim()) {
      setError('Escribe tu PIN de la intranet para confirmar.');
      return;
    }
    setGuardandoRevision(true);
    setError('');
    const ids = revisionTodas.entradas.map((entrada) => entrada.medicacionId);
    const tomadas = revisionTodas.entradas.map((entrada) => revisionMarcas[entrada.medicacionId] ?? true);
    const motivos = revisionTodas.entradas.map((entrada) => tomadas[revisionTodas.entradas.findIndex((e) => e.medicacionId === entrada.medicacionId)] ? '' : (revisionMotivos[entrada.medicacionId] ?? '').trim());
    const { data, error: err } = await supabase.rpc('crm_confirmar_tomas_masivas', {
      p_fecha: diaIso,
      p_medicacion_ids: ids,
      p_tomadas: tomadas,
      p_motivos: motivos,
      p_pin: revisionPin.trim(),
    });
    setGuardandoRevision(false);
    if (err) {
      console.error('Error al confirmar las medicaciones', err);
      setError(err.message === 'PIN_INCORRECTO'
        ? 'El PIN no es válido o no está activo en la intranet.'
        : err.message === 'INYECTABLE_NO_AUTORIZADO'
          ? 'La medicación inyectable solo puede confirmarla como administrada personal de enfermería o medicina.'
          : 'No se pudo confirmar la selección. Inténtalo de nuevo.');
      return;
    }
    const resultado = (data as { out_guardadas: number; out_autorizado_por: string }[] | null)?.[0];
    const ahora = new Date().toISOString();
    const mapa: Record<string, TomaRegistro> = {};
    revisionTodas.entradas.forEach((entrada, index) => {
      const tomada = tomadas[index];
      mapa[entrada.medicacionId] = {
        medicacionId: entrada.medicacionId,
        tomada,
        anotacion: tomada ? '' : (motivos[index] ?? ''),
        registradoPorNombre: resultado?.out_autorizado_por ?? '',
        updatedAt: ahora,
      };
    });
    setTomas((prev) => ({ ...prev, ...mapa }));
    setRevisionTodas(null);
    setRevisionMarcas({});
    setRevisionMotivos({});
    setRevisionPin('');
    setRevisionPaso('seleccion');
  };

  const aplicarLectura = useCallback((r: ResultadoLectura) => {
    setTomas((prev) => ({
      ...prev,
      [r.medicacionId]: {
        medicacionId: r.medicacionId,
        tomada: r.tomada,
        anotacion: r.anotacion,
        registradoPorNombre: r.registradoPorNombre,
        updatedAt: new Date().toISOString(),
      },
    }));
  }, []);

  const rescatesFiltrados = useMemo(
    () => (filterResidente ? rescates.filter((r) => r.usuario_servicio_id === filterResidente) : rescates),
    [rescates, filterResidente],
  );

  const esHoy = toIsoDate(hoy) === diaIso;
  const tituloDia = seleccionado.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Tratamientos del día</h2>
          <p className="text-xs mt-1" style={{ color: '#64748B' }}>Medicación que preparar por turno. Solo tratamientos en proceso.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setShowRescate(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-all hover:opacity-90" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>
            <AlertTriangle size={14} />RESCATE
          </button>
          <button onClick={() => setLectorAbierto(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-all hover:opacity-90" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
            <ScanLine size={14} />Leer QR
          </button>
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
            <User size={16} style={{ color: '#64748B' }} />
            <select
              value={filterResidente}
              onChange={(e) => setFilterResidente(e.target.value)}
              aria-label="Filtrar por usuario"
              className="bg-transparent text-sm outline-none cursor-pointer min-w-[140px]"
              style={{ color: '#0F172A' }}
            >
              <option value="">Todos los usuarios</option>
              {residentes.map((r) => <option key={r.id} value={r.id}>{`${r.nombre} ${r.apellidos ?? ''}`.trim()}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
            <Building2 size={16} style={{ color: '#64748B' }} />
            <select
              value={filterCentro}
              onChange={(e) => setFilterCentro(e.target.value)}
              aria-label="Filtrar por centro"
              className="bg-transparent text-sm outline-none cursor-pointer min-w-[140px]"
              style={{ color: '#0F172A' }}
            >
              <option value="">Todos los centros</option>
              {centros.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <button onClick={() => setSeleccionado(addDays(semanaInicio, -7))} className="p-2 rounded-lg cursor-pointer transition-colors hover:bg-slate-100" aria-label="Semana anterior">
            <ChevronLeft size={16} style={{ color: '#475569' }} />
          </button>
          <button onClick={() => setSeleccionado(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()))} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#334155' }}>Hoy</button>
          <button onClick={() => setSeleccionado(addDays(semanaInicio, 7))} className="p-2 rounded-lg cursor-pointer transition-colors hover:bg-slate-100" aria-label="Semana siguiente">
            <ChevronRight size={16} style={{ color: '#475569' }} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {diasSemana.map((dia, index) => {
          const iso = toIsoDate(dia);
          const activo = iso === diaIso;
          const esDiaHoy = iso === toIsoDate(hoy);
          return (
            <button
              key={iso}
              onClick={() => setSeleccionado(dia)}
              className="flex flex-col items-center py-2.5 rounded-xl cursor-pointer transition-all"
              style={{
                backgroundColor: activo ? '#0369A1' : '#FFFFFF',
                border: `1px solid ${activo ? '#0369A1' : esDiaHoy ? '#7DD3FC' : '#E2E8F0'}`,
                color: activo ? '#FFFFFF' : '#0F172A',
              }}
            >
              <span className="text-[11px] font-medium" style={{ color: activo ? '#E0F2FE' : '#64748B' }}>{DIAS_SEMANA[index]}</span>
              <span className="text-base font-bold">{dia.getDate()}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold capitalize" style={{ color: '#0F172A' }}>{tituloDia}{esHoy ? ' (hoy)' : ''}</h3>
      </div>

      {error && <p className="flex items-center gap-1.5 text-xs" style={{ color: '#DC2626' }}><AlertCircle size={12} />{error}</p>}

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 size={20} className="animate-spin" style={{ color: '#0369A1' }} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {TURNOS.map(turno => {
            const entradas = entradasPorTurno[turno.id];
            const pendientes = entradas.filter((e) => !tomas[e.medicacionId]);
            const registradas = entradas.filter((e) => tomas[e.medicacionId]);
            const TurnoIcon = turno.Icon;
            return (
              <div key={turno.id} className="rounded-2xl p-4 space-y-3" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: turno.color }}>
                    <span className="p-1.5 rounded-lg" style={{ backgroundColor: turno.bg, border: `1px solid ${turno.border}` }}><TurnoIcon size={14} /></span>
                    {turno.label}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>{pendientes.length}</span>
                    {entradas.length > 0 && (
                      <button
                        onClick={() => setTurnoImprimir(turno.id)}
                        title={`Imprimir hoja del turno ${turno.label} con QR`}
                        className="p-1.5 rounded-lg cursor-pointer transition-colors hover:bg-slate-100"
                      >
                        <Printer size={16} style={{ color: '#475569' }} />
                      </button>
                    )}
                  </span>
                </div>
                {pendientes.length === 0 ? (
                  <p className="text-sm text-center py-6" style={{ color: '#94A3B8' }}>
                    {registradas.length === 0 ? 'Sin medicación en este turno' : 'Todo registrado en este turno'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {pendientesAgrupados[turno.id].map(grupo => {
                      const key = `${turno.id}:${grupo.residente}`;
                      const abierto = gruposAbiertos.has(key);
                      return (
                        <div key={key} className="rounded-xl overflow-hidden" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
                          <div className="flex items-center gap-1 pl-3 pr-2 py-2" style={{ backgroundColor: '#F8FAFC' }}>
                            <button onClick={() => toggleGrupo(key)} className="flex items-center gap-1.5 flex-1 min-w-0 text-left cursor-pointer" title="Ver medicación de esta persona">
                              {abierto ? <ChevronDown size={15} style={{ color: '#0369A1' }} /> : <ChevronRight size={15} style={{ color: '#0369A1' }} />}
                              <span className="text-sm font-semibold truncate" style={{ color: '#0F172A' }}>{grupo.residente}</span>
                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md" style={{ backgroundColor: '#E0F2FE', color: '#0369A1' }}>{grupo.entradas.length}</span>
                            </button>
                            <button
                              onClick={() => abrirRevisionTodas(grupo.entradas)}
                              disabled={guardandoId !== null || guardandoRevision}
                              title="Marcar todas como tomadas"
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                              style={{ backgroundColor: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' }}
                            >
                              <CheckSquare size={12} /> Todas
                            </button>
                          </div>
                          {abierto && (
                            <div className="p-2 space-y-2">
                              {grupo.entradas.map(entrada => (
                                <CrmMedicacionTomaRow
                                  key={entrada.key}
                                  residente={entrada.residente}
                                  tratamiento={entrada.tratamiento}
                                  medicacion={entrada.medicacion}
                                  guardando={guardandoId === entrada.medicacionId}
                                  onGuardar={(tomada, anotacion) => guardarToma(entrada.medicacionId, tomada, anotacion)}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {registradas.length > 0 && (
                  <details className="group">
                    <summary className="text-xs font-medium cursor-pointer select-none" style={{ color: '#475569' }}>
                      Registradas ({registradas.length})
                    </summary>
                    <div className="space-y-2 mt-2">
                      {registradas.map(entrada => (
                        <CrmTomaRegistradaItem
                          key={entrada.key}
                          residente={entrada.residente}
                          medicacion={entrada.medicacion}
                          registro={tomas[entrada.medicacionId]}
                        />
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold" style={{ color: '#DC2626' }}>Rescates del día ({rescatesFiltrados.length})</h3>
        {rescatesFiltrados.length === 0 ? (
          <p className="text-sm" style={{ color: '#94A3B8' }}>No hay rescates registrados este día</p>
        ) : (
          rescatesFiltrados.map((r) => {
            const hora = new Date(r.fecha_hora).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
            const residente = `${r.usuarios_servicios?.nombre ?? ''} ${r.usuarios_servicios?.apellidos ?? ''}`.trim();
            return (
              <div key={r.id} className="rounded-xl p-4 space-y-2" style={{ backgroundColor: '#FFFFFF', border: '1px solid #FECACA', borderLeft: '4px solid #DC2626' }}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md" style={{ backgroundColor: '#FEF2F2', color: '#DC2626' }}>{METODO_LABEL[r.metodo] ?? r.metodo}</span>
                  <span className="text-sm font-semibold" style={{ color: '#0F172A' }}>{residente}</span>
                  <span className="text-xs" style={{ color: '#64748B' }}>{hora}</span>
                </div>
                {r.medicacion && <p className="text-xs" style={{ color: '#475569' }}><strong>Medicación:</strong> {r.medicacion}{r.dosis ? ` (${r.dosis})` : ''}</p>}
                <p className="text-sm" style={{ color: '#1E293B' }}>{r.descripcion}</p>
                <p className="text-xs" style={{ color: '#94A3B8' }}>Registrado por {r.registrado_por_nombre || 'desconocido'}</p>
              </div>
            );
          })
        )}
      </div>

      {revisionTodas && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.52)' }}>
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-5 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h3 className="text-base font-bold" style={{ color: '#0F172A' }}>Revisar todas las medicaciones</h3>
                <p className="text-sm mt-1" style={{ color: '#64748B' }}>{revisionTodas.residente}</p>
                <p className="text-xs mt-1" style={{ color: '#64748B' }}>Todas empiezan marcadas como «Sí». Cambia solo las que no se hayan tomado.</p>
              </div>
              <button type="button" onClick={() => { setRevisionTodas(null); setRevisionPaso('seleccion'); setRevisionPin(''); }} disabled={guardandoRevision} className="px-2 py-1 rounded-lg text-sm cursor-pointer disabled:opacity-50" style={{ color: '#64748B' }}>Cerrar</button>
            </div>
            <div className="space-y-2">
              {revisionTodas.entradas.map((entrada) => {
                const tomada = revisionMarcas[entrada.medicacionId] ?? true;
                const motivo = revisionMotivos[entrada.medicacionId] ?? '';
                return (
                  <div key={entrada.key} className="rounded-xl p-3" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold" style={{ color: '#0F172A' }}>{entrada.medicacion.nombre}{entrada.medicacion.dosis ? ` · ${entrada.medicacion.dosis}` : ''}</p>
                        <p className="text-xs mt-1" style={{ color: '#64748B' }}>{entrada.tratamiento}{entrada.medicacion.frecuencia_horas ? ` · cada ${entrada.medicacion.frecuencia_horas} h` : ''}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button type="button" onClick={() => cambiarRevisionMarca(entrada.medicacionId, true)} disabled={guardandoRevision} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={tomada ? { backgroundColor: '#15803D', color: '#FFFFFF' } : { backgroundColor: '#FFFFFF', color: '#15803D', border: '1px solid #BBF7D0' }}>Sí</button>
                        <button type="button" onClick={() => cambiarRevisionMarca(entrada.medicacionId, false)} disabled={guardandoRevision} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={!tomada ? { backgroundColor: '#B91C1C', color: '#FFFFFF' } : { backgroundColor: '#FFFFFF', color: '#B91C1C', border: '1px solid #FECACA' }}>No</button>
                      </div>
                    </div>
                    {!tomada && revisionPaso === 'seleccion' && <textarea value={motivo} onChange={(event) => setRevisionMotivos((prev) => ({ ...prev, [entrada.medicacionId]: event.target.value }))} rows={2} maxLength={300} placeholder="Motivo de no tomar esta medicación" className="w-full mt-3 px-3 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #FECACA', backgroundColor: '#FFFFFF', color: '#0F172A' }} />}
                  </div>
                );
              })}
            </div>
            {error && <p className="flex items-center gap-1.5 text-xs mt-3" style={{ color: '#B91C1C' }}><AlertCircle size={12} />{error}</p>}
            {revisionPaso === 'pin' && (
              <div className="mt-4 p-4 rounded-xl space-y-2" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <label className="block text-sm font-semibold" style={{ color: '#0F172A' }}>Introduce un PIN válido de la intranet</label>
                <p className="text-xs" style={{ color: '#64748B' }}>La confirmación quedará registrada a nombre del titular del PIN en los logs.</p>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={revisionPin}
                  onChange={(event) => setRevisionPin(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && revisionPin.trim() && !guardandoRevision) confirmarRevisionConPin(); }}
                  disabled={guardandoRevision}
                  placeholder="PIN"
                  className="w-full px-3 py-2.5 rounded-lg text-base tracking-[0.4em] outline-none"
                  style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }}
                />
              </div>
            )}
            <div className="flex justify-end gap-2 mt-5">
              {revisionPaso === 'seleccion' ? (
                <>
                  <button type="button" onClick={() => { setRevisionTodas(null); setRevisionPaso('seleccion'); }} disabled={guardandoRevision} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
                  <button type="button" onClick={pasarAPasoPin} disabled={guardandoRevision} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>Confirmar selección</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { setRevisionPaso('seleccion'); setRevisionPin(''); setError(''); }} disabled={guardandoRevision} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Volver</button>
                  <button type="button" onClick={confirmarRevisionConPin} disabled={guardandoRevision || !revisionPin.trim()} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#15803D', color: '#FFFFFF' }}>{guardandoRevision ? 'Guardando...' : 'Confirmar con PIN'}</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showRescate && (
        <CrmRescateModal
          residentes={residentes}
          residenteInicialId={filterResidente}
          onClose={() => setShowRescate(false)}
          onSaved={() => { setShowRescate(false); loadRescates(); }}
        />
      )}

      {turnoImprimir && (
        <CrmQrImpresionTurnoModal
          pauta={turnoImprimir}
          labelTurno={TURNOS.find((t) => t.id === turnoImprimir)?.label ?? turnoImprimir}
          fechaIso={diaIso}
          entradas={entradasQrPorTurno[turnoImprimir]}
          onClose={() => setTurnoImprimir(null)}
        />
      )}

      {lectorAbierto && (
        <CrmQrLectorModal
          onRegistrada={aplicarLectura}
          onClose={() => setLectorAbierto(false)}
        />
      )}
    </div>
  );
}
