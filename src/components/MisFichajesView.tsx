import { useState, useEffect, useCallback, Fragment } from 'react';
import {
  Clock, RefreshCw, Download, Calendar, AlertTriangle, X,
  ChevronUp, ChevronDown, CheckCircle2, FileText, Send, Car,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../supabaseClient';
import type { SocietyTheme } from '../themes';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Fichaje {
  id: string;
  empleado_id: string | null;
  nombre_empleado: string;
  fecha: string;
  timestamp: string;
  tipo_evento: 'entrada' | 'salida' | 'pausa_inicio' | 'pausa_fin' | 'permiso' | 'permiso_fin';
  dispositivo: string | null;
  ubicacion: string | null;
  nota_correccion: string | null;
  timestamp_corregido: string | null;
  motivo_correccion: string | null;
}

interface JornadaResumen {
  fecha: string;
  entrada: string | null;
  salida: string | null;
  entrada_original: string | null;
  salida_original: string | null;
  entrada_corregida: boolean;
  salida_corregida: boolean;
  motivo_correccion: string | null;
  pausa_inicio: string | null;
  pausa_fin: string | null;
  permiso: string | null;
  permiso_fin: string | null;
  duracion_permiso: number | null;
  duracion_bruta: number | null;
  duracion_neta: number | null;
  empleado_id: string | null;
  fichaje_entrada_id: string | null;
  fichaje_salida_id: string | null;
  es_nocturno: boolean;
}

interface Correccion {
  id: string;
  fichaje_id: string | null;
  fecha: string;
  entrada_original: string | null;
  salida_original: string | null;
  entrada_propuesta: string | null;
  salida_propuesta: string | null;
  motivo: string;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'anulada';
  validado_por_nombre: string | null;
  respuesta_rrhh: string | null;
  validado_at: string | null;
  created_at: string;
  clasificacion_ausencia: 'no_fichado' | 'dia_libre' | 'dia_compensado' | 'festivo' | 'asuntos_propios' | null;
  sociedad_id: string | null;
}

interface VehicleLogEntry {
  id: string;
  vehicle_id: string;
  user_id: string | null;
  user_nombre: string | null;
  fecha_inicio: string;
  fecha_fin: string | null;
  km_inicio: number | null;
  km_fin: number | null;
  duracion_minutos: number | null;
  tipo: string;
  created_at: string;
  vehicles: { matricula: string; modelo: string } | null;
}

// ── Constants ────────────────────────────────────────────────────────────────

const DEFAULT_DAILY_HOURS = 8;
const TOLERANCE_MIN = 20;
const MAX_RANGE_DAYS = 30; // 1 month

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function formatDuration(minutes: number | null) {
  if (minutes === null || minutes < 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function isIncident(minutes: number | null, expectedMinutes: number = DEFAULT_DAILY_HOURS * 60): boolean {
  if (minutes === null) return false;
  return minutes > expectedMinutes + TOLERANCE_MIN || minutes < expectedMinutes - TOLERANCE_MIN;
}

function incidentType(minutes: number | null, expectedMinutes: number = DEFAULT_DAILY_HOURS * 60): 'excess' | 'deficit' | null {
  if (minutes === null) return null;
  if (minutes > expectedMinutes + TOLERANCE_MIN) return 'excess';
  if (minutes < expectedMinutes - TOLERANCE_MIN) return 'deficit';
  return null;
}

function effectiveTs(f: Fichaje): string {
  return f.timestamp_corregido ?? f.timestamp;
}

function mergeCorreccionesIntoFichajes(fichajes: Fichaje[], correcciones: Correccion[]): Fichaje[] {
  const result = fichajes.map((f) => ({ ...f }));
  const aprobadas = correcciones
    .filter((c) => c.estado === 'aprobada' && (c.entrada_propuesta || c.salida_propuesta))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  for (const correccion of aprobadas) {
    if (!correccion.empleado_id) continue;
    const dayIndexes = result
      .map((f, index) => ({ f, index }))
      .filter(({ f }) => f.empleado_id === correccion.empleado_id && f.fecha === correccion.fecha);
    const entradaIndex = dayIndexes.find(({ f }) => f.tipo_evento === 'entrada')?.index;
    const salidaIndexes = dayIndexes.filter(({ f }) => f.tipo_evento === 'salida').map(({ index }) => index);
    const salidaIndex = salidaIndexes[salidaIndexes.length - 1];

    if (correccion.entrada_propuesta && entradaIndex !== undefined) {
      result[entradaIndex] = {
        ...result[entradaIndex],
        timestamp_corregido: correccion.entrada_propuesta,
        motivo_correccion: correccion.motivo,
      };
    } else if (correccion.entrada_propuesta) {
      result.push({
        id: `correccion-${correccion.id}-entrada`,
        empleado_id: correccion.empleado_id,
        nombre_empleado: correccion.nombre_empleado,
        fecha: correccion.fecha,
        timestamp: correccion.entrada_propuesta,
        tipo_evento: 'entrada',
        dispositivo: null,
        ubicacion: null,
        nota_correccion: 'Entrada corregida aprobada',
        timestamp_corregido: null,
        motivo_correccion: correccion.motivo,
      });
    }

    if (correccion.salida_propuesta && salidaIndex !== undefined) {
      result[salidaIndex] = {
        ...result[salidaIndex],
        timestamp_corregido: correccion.salida_propuesta,
        motivo_correccion: correccion.motivo,
      };
    } else if (correccion.salida_propuesta) {
      result.push({
        id: `correccion-${correccion.id}-salida`,
        empleado_id: correccion.empleado_id,
        nombre_empleado: correccion.nombre_empleado,
        fecha: correccion.fecha,
        timestamp: correccion.salida_propuesta,
        tipo_evento: 'salida',
        dispositivo: null,
        ubicacion: null,
        nota_correccion: 'Salida corregida aprobada',
        timestamp_corregido: null,
        motivo_correccion: correccion.motivo,
      });
    }
  }

  return result;
}

function getTodayDate(): string {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

function isIncompleteJornada(jornada: JornadaResumen): boolean {
  return jornada.entrada === null || jornada.salida === null;
}

function canRequestCorrection(
  jornada: JornadaResumen,
  expectedMinutes: number = DEFAULT_DAILY_HOURS * 60,
  todayDate: string = getTodayDate(),
): boolean {
  if (isIncompleteJornada(jornada)) return jornada.fecha < todayDate;
  return incidentType(jornada.duracion_neta, expectedMinutes) !== null;
}

function buildResumenes(fichajes: Fichaje[]): JornadaResumen[] {
  const sorted = [...fichajes].sort((a, b) => effectiveTs(a).localeCompare(effectiveTs(b)));

  // ── Pair entradas with salidas chronologically ──
  // Each entrada is matched with the next salida that comes after it in time,
  // regardless of calendar day. This correctly handles consecutive night shifts:
  //   Lun 22:00 → Mar 07:00  (shift 1)
  //   Mar 22:00 → Mié 07:00  (shift 2)
  // The 07:00 salida on Tuesday belongs to shift 1, NOT shift 2.
  const pairs: { entrada: Fichaje; salida: Fichaje | null }[] = [];
  let currentEntrada: Fichaje | null = null;

  for (const f of sorted) {
    if (f.tipo_evento === 'entrada') {
      if (currentEntrada) {
        pairs.push({ entrada: currentEntrada, salida: null });
      }
      currentEntrada = f;
    } else if (f.tipo_evento === 'salida') {
      if (currentEntrada) {
        pairs.push({ entrada: currentEntrada, salida: f });
        currentEntrada = null;
      }
    }
  }
  if (currentEntrada) {
    pairs.push({ entrada: currentEntrada, salida: null });
  }

  const resumenes: JornadaResumen[] = [];

  for (const pair of pairs) {
    const entradaF = pair.entrada;
    const salidaF = pair.salida;
    const entradaEff = effectiveTs(entradaF);
    const salidaEff = salidaF ? effectiveTs(salidaF) : null;
    const entradaDate = entradaF.fecha;
    const salidaDate = salidaF?.fecha ?? null;
    const isNocturno = salidaDate !== null && salidaDate !== entradaDate;
    // Night shift: display on the salida day; day shift: on the entrada day
    const displayDate = isNocturno ? salidaDate! : entradaDate;

    // Find pausas/permisos within this pair's time range
    const pausaInicioEv = sorted.find((f) =>
      f.tipo_evento === 'pausa_inicio' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
    const pausaFinEv = sorted.find((f) =>
      f.tipo_evento === 'pausa_fin' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
    const permisoEv = sorted.find((f) =>
      f.tipo_evento === 'permiso' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
    const permisoFinEv = sorted.find((f) =>
      f.tipo_evento === 'permiso_fin' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));

    let duracionNeta: number | null = null;
    if (salidaEff) {
      const diff = new Date(salidaEff).getTime() - new Date(entradaEff).getTime();
      duracionNeta = diff > 0 ? Math.round(diff / 60000) : null;
    }

    let duracionPermiso: number | null = null;
    if (permisoEv && permisoFinEv) {
      const pDiff = new Date(effectiveTs(permisoFinEv)).getTime() - new Date(effectiveTs(permisoEv)).getTime();
      duracionPermiso = pDiff > 0 ? Math.round(pDiff / 60000) : 0;
    }

    resumenes.push({
      fecha: displayDate,
      entrada: entradaEff,
      salida: salidaEff,
      entrada_original: entradaF.timestamp_corregido ? entradaF.timestamp : null,
      salida_original: salidaF?.timestamp_corregido ? salidaF.timestamp : null,
      entrada_corregida: !!entradaF.timestamp_corregido,
      salida_corregida: !!salidaF?.timestamp_corregido,
      motivo_correccion: entradaF.motivo_correccion ?? salidaF?.motivo_correccion ?? null,
      pausa_inicio: pausaInicioEv ? effectiveTs(pausaInicioEv) : null,
      pausa_fin: pausaFinEv ? effectiveTs(pausaFinEv) : null,
      permiso: permisoEv ? effectiveTs(permisoEv) : null,
      permiso_fin: permisoFinEv ? effectiveTs(permisoFinEv) : null,
      duracion_permiso: duracionPermiso,
      duracion_bruta: duracionNeta,
      duracion_neta: duracionNeta,
      empleado_id: entradaF.empleado_id,
      fichaje_entrada_id: entradaF.id,
      fichaje_salida_id: salidaF?.id ?? null,
      es_nocturno: isNocturno,
    });
  }

  return resumenes
    .filter((r) => r.duracion_neta !== null || r.entrada !== null)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

function toLocalTimeInputValue(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function normalizeTimeInput(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function fromTimeInputValue(date: string, time: string): string | null {
  const normalized = normalizeTimeInput(time);
  if (!normalized) return null;
  return new Date(`${date}T${normalized}:00`).toISOString();
}

function formatPdfDate(date: string): string {
  const parts = date.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : date;
}

function drawPdfWrappedText(doc: jsPDF, text: string, x: number, y: number, width: number, lineHeight = 4.5): number {
  const lines = doc.splitTextToSize(text, width) as string[];
  doc.text(lines, x, y);
  return y + lines.length * lineHeight;
}

// ── PDF Export ────────────────────────────────────────────────────────────────

function exportPDF(
  resumenes: JornadaResumen[],
  correcciones: Correccion[],
  nombreEmpleado: string,
  desde: string,
  hasta: string,
  expectedMinutes: number = DEFAULT_DAILY_HOURS * 60,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const generatedAt = new Date().toLocaleString('es-ES');
  const verificationCode = `${Date.now().toString(36)}-${resumenes.length}-${correcciones.length}`.toUpperCase();

  const drawHeader = () => {
    doc.setFillColor(12, 74, 110);
    doc.rect(0, 0, pageWidth, 38, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.text('Mis Fichajes', margin, 17);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Informe personal de asistencia', margin, 24);
    doc.setFontSize(8);
    doc.text(`Generado: ${generatedAt}`, pageWidth - margin, 24, { align: 'right' });
  };

  const ensureSpace = (y: number, required: number): number => {
    if (y + required <= pageHeight - 16) return y;
    doc.addPage();
    drawHeader();
    return 50;
  };

  drawHeader();
  let y = 50;
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(margin, y - 7, contentWidth, 25, 3, 3, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(nombreEmpleado || 'Empleado', margin + 6, y + 1);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Periodo: ${desde ? formatPdfDate(desde) : '—'} — ${hasta ? formatPdfDate(hasta) : '—'}`, margin + 6, y + 9);
  doc.text(`${resumenes.length} jornadas · ${formatDuration(resumenes.reduce((total, r) => total + (r.duracion_neta ?? 0), 0))} totales`, margin + 6, y + 15);
  y += 32;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Resumen diario', margin, y);
  y += 7;

  const columns = [
    { label: 'Fecha', width: 28 }, { label: 'Entrada', width: 25 }, { label: 'Salida', width: 25 },
    { label: 'Horas', width: 25 }, { label: 'Incidencia', width: 35 }, { label: 'Estado', width: 42 },
  ];
  const rowHeight = 9;
  const drawTableHeader = () => {
    doc.setFillColor(12, 74, 110);
    doc.rect(margin, y, contentWidth, rowHeight, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    let x = margin + 3;
    for (const column of columns) { doc.text(column.label, x, y + 5.8); x += column.width; }
    y += rowHeight;
  };
  drawTableHeader();

  resumenes.forEach((r, index) => {
    y = ensureSpace(y, rowHeight + 2);
    if (y === 50) drawTableHeader();
    doc.setFillColor(index % 2 === 0 ? 248 : 241, index % 2 === 0 ? 250 : 245, index % 2 === 0 ? 252 : 249);
    doc.rect(margin, y, contentWidth, rowHeight, 'F');
    const inc = incidentType(r.duracion_neta, expectedMinutes);
    const incidentLabel = inc === 'excess' ? 'Exceso' : inc === 'deficit' ? 'Déficit' : 'Normal';
    const status = r.entrada_corregida || r.salida_corregida ? 'Corregido' : 'Registrado';
    const values = [formatPdfDate(r.fecha), formatTime(r.entrada), formatTime(r.salida), formatDuration(r.duracion_neta), incidentLabel, status];    let x = margin + 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    values.forEach((value, valueIndex) => {
      if (valueIndex === 1) doc.setTextColor(22, 163, 74);
      else if (valueIndex === 2) doc.setTextColor(220, 38, 38);
      else if (valueIndex === 4) doc.setTextColor(inc === 'excess' ? 220 : inc === 'deficit' ? 180 : 22, inc === 'excess' ? 38 : inc === 'deficit' ? 83 : 163, inc === 'excess' ? 38 : inc === 'deficit' ? 11 : 74);
      else doc.setTextColor(51, 65, 85);
      doc.text(value, x, y + 5.8);
      x += columns[valueIndex].width;
    });
    y += rowHeight;
  });

  y += 12;
  y = ensureSpace(y, 20);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Solicitudes de corrección', margin, y);
  y += 7;

  if (correcciones.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('No hay correcciones solicitadas en este periodo.', margin, y + 4);
    y += 12;
  } else {
    correcciones.forEach((correccion) => {
      const reasonLines = doc.splitTextToSize(`Motivo: ${correccion.motivo}`, contentWidth - 12) as string[];
      const cardHeight = 24 + reasonLines.length * 4.5;
      y = ensureSpace(y, cardHeight + 3);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(formatPdfDate(correccion.fecha), margin + 6, y + 7);
      const estadoColor = correccion.estado === 'aprobada' ? [22, 163, 74] : correccion.estado === 'rechazada' ? [220, 38, 38] : correccion.estado === 'anulada' ? [100, 116, 139] : [217, 119, 6];
      doc.setTextColor(estadoColor[0], estadoColor[1], estadoColor[2]);
      doc.text(correccion.estado.charAt(0).toUpperCase() + correccion.estado.slice(1), pageWidth - margin - 6, y + 7, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(`Original: ${formatTime(correccion.entrada_original)} — ${formatTime(correccion.salida_original)}`, margin + 6, y + 14);
      doc.text(`Propuesta: ${formatTime(correccion.entrada_propuesta)} — ${formatTime(correccion.salida_propuesta)}`, margin + 6, y + 19);
      drawPdfWrappedText(doc, `Motivo: ${correccion.motivo}`, margin + 6, y + 24, contentWidth - 12);
      y += cardHeight + 4;
    });
  }

  y = ensureSpace(y, 18);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Código de informe: ${verificationCode}`, margin, y + 6);
  doc.text('Documento generado desde el Portal del Empleado', pageWidth - margin, y + 6, { align: 'right' });
  doc.save(`mis-fichajes-${desde || 'periodo'}-${hasta || 'actual'}.pdf`);
}

// ── Correction Modal ──────────────────────────────────────────────────────────

interface CorrectionModalProps {
  jornada: JornadaResumen;
  nombreEmpleado: string;
  empleadoSociedadId: string | null;
  onClose: () => void;
  onSaved: () => void;
}

function CorrectionModal({ jornada, nombreEmpleado, empleadoSociedadId, onClose, onSaved }: CorrectionModalProps) {
  const initialEntrada = toLocalTimeInputValue(jornada.entrada);
  const initialSalida = toLocalTimeInputValue(jornada.salida);
  const [entradaHora, setEntradaHora] = useState(initialEntrada ? initialEntrada.split(':')[0] : '');
  const [entradaMin, setEntradaMin] = useState(initialEntrada ? initialEntrada.split(':')[1] : '');
  const [salidaHora, setSalidaHora] = useState(initialSalida ? initialSalida.split(':')[0] : '');
  const [salidaMin, setSalidaMin] = useState(initialSalida ? initialSalida.split(':')[1] : '');
  const [motivo, setMotivo] = useState('');
  const [ausencia, setAusencia] = useState<'dia_libre' | 'asuntos_propios' | 'dia_compensado' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isAusencia = jornada.entrada === null && jornada.salida === null;

  const handleSave = async () => {
    setError('');
    if (!motivo.trim()) { setError('Debes explicar el motivo de la corrección.'); return; }
    const hasEntrada = entradaHora.trim() !== '' && entradaMin.trim() !== '';
    const hasSalida = salidaHora.trim() !== '' && salidaMin.trim() !== '';
    if (isAusencia && !ausencia && !hasEntrada && !hasSalida) { setError('Selecciona una opción o introduce al menos una hora corregida.'); return; }
    if (!isAusencia && !hasEntrada && !hasSalida) { setError('Debes proponer al menos una hora corregida (horas y minutos).'); return; }
    if ((entradaHora.trim() !== '' || entradaMin.trim() !== '') && !hasEntrada) { setError('Completa las horas y minutos de la entrada.'); return; }
    if ((salidaHora.trim() !== '' || salidaMin.trim() !== '') && !hasSalida) { setError('Completa las horas y minutos de la salida.'); return; }
    const entradaNormalizada = hasEntrada ? normalizeTimeInput(`${entradaHora}:${entradaMin}`) : '';
    const salidaNormalizada = hasSalida ? normalizeTimeInput(`${salidaHora}:${salidaMin}`) : '';
    if ((hasEntrada && !entradaNormalizada) || (hasSalida && !salidaNormalizada)) {
      setError('Horas o minutos fuera de rango. Las horas van de 0 a 23 y los minutos de 0 a 59.');
      return;
    }
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Sin sesión activa');

      const { error: insErr } = await supabase.from('fichajes_correcciones').insert({
        fichaje_id: jornada.fichaje_salida_id ?? jornada.fichaje_entrada_id,
        empleado_id: jornada.empleado_id,
        user_id: user.id,
        nombre_empleado: nombreEmpleado,
        fecha: jornada.fecha,
        entrada_original: jornada.entrada,
        salida_original: jornada.salida,
        entrada_propuesta: entradaNormalizada ? fromTimeInputValue(jornada.fecha, entradaNormalizada) : null,
        salida_propuesta: salidaNormalizada ? fromTimeInputValue(jornada.fecha, salidaNormalizada) : null,
        motivo: motivo.trim(),
        estado: 'pendiente',
        clasificacion_ausencia: isAusencia ? ausencia : null,
        sociedad_id: empleadoSociedadId,
      });
      if (insErr) throw insErr;

      // Notify the assigned supervisor (or RRHH fallback) via edge function
      try {
        const session = (await supabase.auth.getSession()).data.session;
        await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token ?? import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'Apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            type: 'correccion_solicitada',
            empleado_id: jornada.empleado_id,
            nombre_empleado: nombreEmpleado,
            fecha: jornada.fecha,
            motivo: motivo.trim(),
          }),
        });
      } catch {
        // Notification is best-effort; don't block the user
      }

      onSaved();
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al enviar la petición');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}>
      <div className="bg-white rounded-2xl w-full max-w-md mx-4 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between" style={{ background: 'linear-gradient(135deg, #0C4A6E, #0369A1)' }}>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}>
              <AlertTriangle size={14} className="text-white" />
            </div>
            <h2 className="text-white font-semibold text-sm">Solicitar corrección — {jornada.fecha}</h2>
          </div>
          <button onClick={onClose} className="w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#fff' }}>
            <X size={13} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
              <AlertTriangle size={13} style={{ color: '#DC2626' }} />
              <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
            </div>
          )}

          <div className="rounded-lg p-3 text-xs" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <p style={{ color: '#64748B', marginBottom: 4 }}>Registro original:</p>
            <div className="flex gap-4">
              <span>Entrada: <strong style={{ color: '#16A34A' }}>{formatTime(jornada.entrada)}</strong></span>
              <span>Salida: <strong style={{ color: '#DC2626' }}>{formatTime(jornada.salida)}</strong></span>
            </div>
          </div>

          {isAusencia && <div>
            <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Si no fichaste, selecciona una opción</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { value: 'dia_libre' as const, label: 'Día libre' },
                { value: 'asuntos_propios' as const, label: 'Permiso' },
                { value: 'dia_compensado' as const, label: 'Compensatorio' },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setAusencia(ausencia === option.value ? null : option.value)}
                  className="px-2 py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all"
                  style={{
                    backgroundColor: ausencia === option.value ? '#EFF6FF' : '#F8FAFC',
                    color: ausencia === option.value ? '#0369A1' : '#64748B',
                    border: `1.5px solid ${ausencia === option.value ? '#7DD3FC' : '#E2E8F0'}`,
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {!ausencia && <p className="text-xs mt-2" style={{ color: '#94A3B8' }}>Si no seleccionas ninguna opción, podrás introducir las horas corregidas.</p>}
          </div>}

          {(!isAusencia || !ausencia) && <div>
            <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
              Nueva entrada
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={entradaHora}
                  onChange={(e) => setEntradaHora(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="HH"
                  aria-label="Horas de entrada"
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none font-mono tracking-wider text-center"
                  style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                />
                <p className="text-[10px] text-center mt-1" style={{ color: '#94A3B8' }}>Horas</p>
              </div>
              <span className="text-lg font-bold pt-1" style={{ color: '#94A3B8' }}>:</span>
              <div className="flex-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={entradaMin}
                  onChange={(e) => setEntradaMin(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="MM"
                  aria-label="Minutos de entrada"
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none font-mono tracking-wider text-center"
                  style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                />
                <p className="text-[10px] text-center mt-1" style={{ color: '#94A3B8' }}>Minutos</p>
              </div>
            </div>
          </div>}

          {(!isAusencia || !ausencia) && <div>
            <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
              Nueva salida
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={salidaHora}
                  onChange={(e) => setSalidaHora(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="HH"
                  aria-label="Horas de salida"
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none font-mono tracking-wider text-center"
                  style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                />
                <p className="text-[10px] text-center mt-1" style={{ color: '#94A3B8' }}>Horas</p>
              </div>
              <span className="text-lg font-bold pt-1" style={{ color: '#94A3B8' }}>:</span>
              <div className="flex-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={salidaMin}
                  onChange={(e) => setSalidaMin(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="MM"
                  aria-label="Minutos de salida"
                  className="w-full px-3 py-2.5 rounded-xl text-sm outline-none font-mono tracking-wider text-center"
                  style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                />
                <p className="text-[10px] text-center mt-1" style={{ color: '#94A3B8' }}>Minutos</p>
              </div>
            </div>
          </div>}

          <div>
            <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
              Motivo / Incidencia *
            </label>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              placeholder="Ej: Me olvidé de fichar la salida, salí a las 14:00"
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none resize-none"
              style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
            />
            <p className="text-xs mt-1" style={{ color: '#94A3B8' }}>
              {isAusencia && ausencia ? 'La petición se enviará a RRHH para validar esta opción.' : 'Introduce las horas y los minutos por separado. La petición se enviará a RRHH para validación.'}
            </p>
          </div>

          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>
              Cancelar
            </button>
            <button
              onClick={handleSave}
              disabled={saving || !motivo.trim()}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              style={{ backgroundColor: '#0369A1' }}
            >
              {saving ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
              Enviar petición
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface JornadaGroup {
  fecha: string;
  jornadas: JornadaResumen[];
  totalMinutos: number | null;
}

function groupResumenesByDate(resumenes: JornadaResumen[]): JornadaGroup[] {
  const groups = new Map<string, JornadaResumen[]>();
  for (const resumen of resumenes) {
    const current = groups.get(resumen.fecha) ?? [];
    current.push(resumen);
    groups.set(resumen.fecha, current);
  }

  return [...groups.entries()]
    .map(([fecha, jornadas]) => ({
      fecha,
      jornadas,
      totalMinutos: jornadas.some((jornada) => jornada.duracion_neta !== null)
        ? jornadas.reduce((total, jornada) => total + (jornada.duracion_neta ?? 0), 0)
        : null,
    }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// ── Main Component ────────────────────────────────────────────────────────────

interface Props {
  theme: SocietyTheme;
  userId: string | null;
}

export default function MisFichajesView({ theme, userId }: Props) {
  const [fichajes, setFichajes] = useState<Fichaje[]>([]);
  const [correcciones, setCorrecciones] = useState<Correccion[]>([]);
  const [nombreEmpleado, setNombreEmpleado] = useState('');
  const [loading, setLoading] = useState(true);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [error, setError] = useState('');
  const [correctionTarget, setCorrectionTarget] = useState<JornadaResumen | null>(null);
  const [vehicleLogs, setVehicleLogs] = useState<VehicleLogEntry[]>([]);
  const [viewMode, setViewMode] = useState<'asistencia' | 'vehiculos'>('asistencia');
  const [empleadoSociedadId, setEmpleadoSociedadId] = useState<string | null>(null);
  const [horasDiarias, setHorasDiarias] = useState(DEFAULT_DAILY_HOURS);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set());
  const [correccionPage, setCorreccionPage] = useState(0);
  const CORRECCIONES_PER_PAGE = 5;
  const [fichajePage, setFichajePage] = useState(0);
  const FICHAJES_PER_PAGE = 10;

  // Default: last 30 days
  useEffect(() => {
    const today = new Date();
    const start = new Date();
    start.setDate(today.getDate() - 29);
    setHasta(today.toISOString().split('T')[0]);
    setDesde(start.toISOString().split('T')[0]);
  }, []);

  const loadData = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      // Resolve name from user_profiles — this is what fichajes store in nombre_empleado
      const { data: prof } = await supabase
        .from('user_profiles')
        .select('nombre')
        .eq('id', userId)
        .maybeSingle();
      const resolvedNombre = prof?.nombre ?? '';

      // Also try empleados for the name fallback
      const { data: emp } = await supabase
        .from('empleados')
        .select('id, nombre, id_sociedad, horas_diarias')
        .eq('user_id', userId)
        .maybeSingle();

      setNombreEmpleado(resolvedNombre || emp?.nombre || '');
      setEmpleadoSociedadId(emp?.id_sociedad ?? null);
      setHorasDiarias(emp?.horas_diarias != null && Number.isFinite(emp.horas_diarias) && emp.horas_diarias > 0 ? emp.horas_diarias : DEFAULT_DAILY_HOURS);

      // Load fichajes — filter by empleado_id (more reliable than nombre_empleado which can differ between user_profiles and empleados)
      const fichajeEmpleadoId = emp?.id ?? null;
      let fichQuery = supabase
        .from('fichajes')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(2000);
      if (fichajeEmpleadoId) {
        fichQuery = fichQuery.eq('empleado_id', fichajeEmpleadoId);
      } else {
        fichQuery = fichQuery.eq('nombre_empleado', resolvedNombre);
      }
      const { data: fichData, error: fichErr } = await fichQuery;
      if (fichErr) throw fichErr;
      setFichajes((fichData ?? []) as Fichaje[]);

      // Load correcciones for this user
      const { data: corrData } = await supabase
        .from('fichajes_correcciones')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      setCorrecciones((corrData ?? []) as Correccion[]);

      // Load vehicle logs for this user
      const { data: vehData, error: vehErr } = await supabase
        .from('vehicle_logs')
        .select('id, vehicle_id, user_id, user_nombre, fecha_inicio, fecha_fin, km_inicio, km_fin, duracion_minutos, tipo, created_at, vehicles(matricula, modelo)')
        .eq('user_id', userId)
        .order('fecha_inicio', { ascending: false })
        .limit(500);
      if (vehErr) throw vehErr;
      setVehicleLogs((vehData ?? []) as unknown as VehicleLogEntry[]);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al cargar fichajes');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { loadData(); }, [loadData]);

  // Validate date range: max 1 month
  const rangeValid = (() => {
    if (!desde || !hasta) return true;
    const d = new Date(desde);
    const h = new Date(hasta);
    if (d > h) return false;
    const diffDays = (h.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= MAX_RANGE_DAYS;
  })();

  const displayFichajes = mergeCorreccionesIntoFichajes(fichajes, correcciones);
  const filteredFichajes = displayFichajes.filter((f) => {
    if (desde && f.fecha < desde) return false;
    if (hasta && f.fecha > hasta) return false;
    return true;
  });

  const resumenesBase = buildResumenes(filteredFichajes);

  // ── Missing-day detection ──
  // Complete the selected period with dates that have no fichajes.
  const missingDays: JornadaResumen[] = (() => {
    if (!desde || !hasta) return [];

    const fichadoDates = new Set(filteredFichajes.map((f) => f.fecha));

    const result: JornadaResumen[] = [];
    const today = new Date().toISOString().split('T')[0];
    const cursor = new Date(desde + 'T00:00:00');
    const end = new Date((hasta < today ? hasta : today) + 'T00:00:00');

    while (cursor <= end) {
      const dateStr = cursor.toISOString().split('T')[0];
      if (!fichadoDates.has(dateStr)) {
        result.push({
          fecha: dateStr,
          entrada: null,
          salida: null,
          entrada_original: null,
          salida_original: null,
          entrada_corregida: false,
          salida_corregida: false,
          motivo_correccion: null,
          pausa_inicio: null,
          pausa_fin: null,
          permiso: null,
          permiso_fin: null,
          duracion_permiso: null,
          duracion_bruta: null,
          duracion_neta: null,
          empleado_id: fichajes[0]?.empleado_id ?? null,
          fichaje_entrada_id: null,
          fichaje_salida_id: null,
          es_nocturno: false,
        });
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return result;
  })();

  const resumenes = [...resumenesBase, ...missingDays].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const expectedMinutes = Math.round(horasDiarias * 60);
  const gruposPorDia = groupResumenesByDate(resumenes);
  const totalHoras = resumenesBase.reduce((acc, r) => acc + (r.duracion_neta ?? 0), 0);
  const incidentCount = resumenesBase.filter((r) => isIncident(r.duracion_neta, expectedMinutes)).length;
  const pendientesCount = correcciones.filter((c) => c.estado === 'pendiente').length;

  // Correcciones for the selected date range
  const correccionesInRange = correcciones.filter((c) => {
    if (desde && c.fecha < desde) return false;
    if (hasta && c.fecha > hasta) return false;
    return true;
  });

  const filteredVehicleLogs = vehicleLogs.filter((v) => {
    const logDate = v.fecha_inicio.split('T')[0];
    if (desde && logDate < desde) return false;
    if (hasta && logDate > hasta) return false;
    return true;
  });

  const handleExportPDF = () => {
    if (!rangeValid || resumenes.length === 0) return;
    exportPDF(resumenes, correccionesInRange, nombreEmpleado || 'Empleado', desde, hasta, expectedMinutes);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: theme.primaryLight }}>
            <Clock size={18} style={{ color: theme.primary }} />
          </div>
          <div>
            <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>Mis Fichajes</h3>
            {!loading && viewMode === 'asistencia' && (
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {resumenes.length} jornada{resumenes.length !== 1 ? 's' : ''} · {formatDuration(totalHoras)} totales · Jornada objetivo: {formatDuration(expectedMinutes)} ± {TOLERANCE_MIN} min
              </p>
            )}
            {!loading && viewMode === 'vehiculos' && (
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {filteredVehicleLogs.length} registro{filteredVehicleLogs.length !== 1 ? 's' : ''} de vehículo
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {/* View toggle */}
          <div className="flex rounded-xl overflow-hidden" style={{ border: `1px solid ${theme.border}` }}>
            <button
              onClick={() => setViewMode('asistencia')}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer transition-all"
              style={{
                backgroundColor: viewMode === 'asistencia' ? theme.primary : theme.bgCard,
                color: viewMode === 'asistencia' ? '#FFFFFF' : theme.textSecondary,
              }}
            >
              <Clock size={13} /> Asistencia
            </button>
            <button
              onClick={() => setViewMode('vehiculos')}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer transition-all"
              style={{
                backgroundColor: viewMode === 'vehiculos' ? theme.primary : theme.bgCard,
                color: viewMode === 'vehiculos' ? '#FFFFFF' : theme.textSecondary,
              }}
            >
              <Car size={13} /> Vehículos
            </button>
          </div>
          {viewMode === 'asistencia' && (
            <button
              onClick={handleExportPDF}
              disabled={loading || resumenes.length === 0 || !rangeValid}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all duration-150 disabled:opacity-50"
              style={{ backgroundColor: theme.primary, color: '#FFFFFF' }}
            >
              <Download size={14} />
              Descargar PDF
            </button>
          )}
        </div>
      </div>

      {/* Date filter */}
      <div className="rounded-2xl p-4" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar size={15} style={{ color: theme.textSecondary }} />
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>Periodo:</span>
          </div>
          <input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm outline-none cursor-pointer"
            style={{ backgroundColor: theme.bg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
          />
          <span style={{ color: theme.textSecondary }}>—</span>
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm outline-none cursor-pointer"
            style={{ backgroundColor: theme.bg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
          />
          <span className="text-xs" style={{ color: theme.textSecondary }}>
            Máximo 1 mes (30 días)
          </span>
          {!rangeValid && (
            <span className="text-xs font-medium" style={{ color: '#DC2626' }}>
              El rango no puede superar los 30 días
            </span>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Jornadas', value: resumenes.length, color: theme.primary, bg: theme.primaryLight },
          { label: 'Horas totales', value: formatDuration(totalHoras), color: '#0369A1', bg: '#EFF6FF' },
          { label: 'Incidencias', value: incidentCount, color: '#DC2626', bg: '#FEF2F2' },
          { label: 'Pet. pendientes', value: pendientesCount, color: '#D97706', bg: '#FFFBEB' },
        ].map((kpi, i) => (
          <div key={i} className="rounded-xl p-4" style={{ backgroundColor: kpi.bg }}>
            <p className="text-2xl font-bold" style={{ color: kpi.color }}>{kpi.value}</p>
            <p className="text-xs font-medium mt-0.5" style={{ color: kpi.color + 'AA' }}>{kpi.label}</p>
          </div>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm" style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}>
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {/* Asistencia table */}
      {viewMode === 'asistencia' && (
      <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <RefreshCw size={20} className="animate-spin" style={{ color: theme.textSecondary }} />
          </div>
        ) : resumenes.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <Clock size={32} style={{ color: theme.border, margin: '0 auto 8px' }} />
            <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>No hay fichajes en este periodo</p>
            <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>Ajusta el rango de fechas para ver registros</p>
          </div>
        ) : (
          (() => {
            const totalPages = Math.ceil(gruposPorDia.length / FICHAJES_PER_PAGE);
            const safePage = Math.min(fichajePage, totalPages - 1);
            const startIdx = safePage * FICHAJES_PER_PAGE;
            const pageGroups = gruposPorDia.slice(startIdx, startIdx + FICHAJES_PER_PAGE);
            return (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: '760px' }}>
              <thead>
                <tr style={{ backgroundColor: theme.bg, borderBottom: `1px solid ${theme.border}` }}>
                  {['Fecha', 'Entrada', 'Salida', 'Permiso', 'Horas Totales', 'Incidencia', 'Acción'].map((h) => (
                    <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: theme.border }}>
                {pageGroups.map((grupo) => {
                  const isExpanded = expandedDates.has(grupo.fecha);
                  const hasMultiple = grupo.jornadas.length > 1;
                  const first = grupo.jornadas[0];
                  const last = grupo.jornadas[grupo.jornadas.length - 1];
                  const groupIncidences = grupo.jornadas.map((jornada) => incidentType(jornada.duracion_neta, expectedMinutes)).filter(Boolean);
                  const groupInc = groupIncidences.includes('excess') ? 'excess' : groupIncidences.includes('deficit') ? 'deficit' : null;
                  const corrForDate = correcciones.filter((c) => c.fecha === grupo.fecha);
                  const correctionTargetJornada = grupo.jornadas.find((jornada) => canRequestCorrection(jornada, expectedMinutes)) ?? first;
                  const ausenciaAprobada = corrForDate.find((c) => c.estado === 'aprobada' && c.clasificacion_ausencia && c.clasificacion_ausencia !== 'no_fichado');
                  const ausenciaLabel = ausenciaAprobada?.clasificacion_ausencia === 'dia_libre' ? 'Día libre' : ausenciaAprobada?.clasificacion_ausencia === 'dia_compensado' ? 'Compensatorio' : ausenciaAprobada?.clasificacion_ausencia === 'festivo' ? 'Festivo' : ausenciaAprobada?.clasificacion_ausencia === 'asuntos_propios' ? 'Permiso' : null;
                  const toggleDate = () => setExpandedDates((current) => {
                    const next = new Set(current);
                    if (next.has(grupo.fecha)) next.delete(grupo.fecha); else next.add(grupo.fecha);
                    return next;
                  });
                  const renderIncident = (inc: 'excess' | 'deficit' | null, jornada: JornadaResumen) => (
                    <>
                      {inc === 'excess' && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}><ChevronUp size={10} /> Exceso</span>}
                      {inc === 'deficit' && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FFFBEB', color: '#D97706', border: '1px solid #FDE68A' }}><ChevronDown size={10} /> Déficit</span>}
                      {!inc && jornada.duracion_neta !== null && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }}><CheckCircle2 size={11} /> Normal</span>}
                      {!inc && jornada.duracion_neta === null && jornada.entrada === null && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}><AlertTriangle size={10} /> No fichado</span>}
                      {!inc && jornada.duracion_neta === null && jornada.entrada !== null && jornada.salida === null && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}><AlertTriangle size={10} /> Fichaje incompleto</span>}
                    </>
                  );
                  const renderAction = (jornada: JornadaResumen) => {
                    const jornadaCorrecciones = correcciones.filter((c) => c.fecha === jornada.fecha);
                    const activeCorrecciones = jornadaCorrecciones.filter((c) => c.estado === 'aprobada' || c.estado === 'pendiente');
                    if (activeCorrecciones.some((c) => c.estado === 'aprobada')) return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }}><CheckCircle2 size={11} /> Resuelta</span>;
                    if (activeCorrecciones.some((c) => c.estado === 'pendiente')) return <span className="text-xs font-medium" style={{ color: '#D97706' }}>Petición enviada</span>;
                    if (!canRequestCorrection(jornada, expectedMinutes)) {
                      return <span className="text-xs" style={{ color: theme.textSecondary }}>{isIncompleteJornada(jornada) && jornada.fecha >= getTodayDate() ? 'Disponible mañana' : '—'}</span>;
                    }
                    return <button onClick={() => setCorrectionTarget(jornada)} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-150 hover:opacity-80" style={{ backgroundColor: '#FFFBEB', color: '#D97706', border: '1px solid #FDE68A' }}><AlertTriangle size={11} /> Corregir</button>;
                  };
                  return (
                    <Fragment key={grupo.fecha}>
                      <tr className="hover:bg-slate-50 transition-colors">
                        <td className="px-4 py-3 text-xs font-medium" style={{ color: theme.textPrimary }}>
                          <div className="flex items-center gap-2">
                            {hasMultiple && (
                              <button
                                onClick={toggleDate}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer"
                                style={{ backgroundColor: theme.primaryLight, color: theme.primary }}
                                title={isExpanded ? 'Ocultar tramos del día' : 'Mostrar tramos del día'}
                              >
                                {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                {isExpanded ? `−${grupo.jornadas.length}` : `+${grupo.jornadas.length}`}
                              </button>
                            )}
                            <span>{grupo.fecha}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: first.entrada ? '#16A34A' : '#CBD5E1' }}>{formatTime(first.entrada)}{hasMultiple && <span className="block text-[10px] font-normal" style={{ color: theme.textSecondary }}>Primer tramo</span>}</td>
                        <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: last.salida ? '#DC2626' : '#CBD5E1' }}>{formatTime(last.salida)}{hasMultiple && <span className="block text-[10px] font-normal" style={{ color: theme.textSecondary }}>Último tramo</span>}</td>
                        <td className="px-4 py-3 text-xs" style={{ color: '#7C3AED' }}>{grupo.jornadas.filter((jornada) => jornada.permiso).length > 1 ? 'Varios' : first.permiso ? formatTime(first.permiso) : <span style={{ color: '#CBD5E1' }}>—</span>}</td>
                        <td className="px-4 py-3 text-sm font-bold" style={{ color: grupo.totalMinutos !== null ? (groupInc ? '#DC2626' : theme.primary) : first.entrada === null ? '#DC2626' : '#CBD5E1' }}>{grupo.totalMinutos === null && first.entrada === null ? 'No fichado' : formatDuration(grupo.totalMinutos)}</td>
                        <td className="px-4 py-3">{ausenciaLabel ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#EFF6FF', color: '#2563EB', border: '1px solid #BFDBFE' }}>{ausenciaLabel}</span> : groupInc ? renderIncident(groupInc, first) : groupIncidences.length > 1 ? <span className="text-xs font-semibold" style={{ color: '#D97706' }}>Varias incidencias</span> : renderIncident(null, first)}</td>
                        <td className="px-4 py-3">{renderAction(correctionTargetJornada)}</td>
                      </tr>
                      {isExpanded && grupo.jornadas.map((jornada, index) => {
                        const inc = incidentType(jornada.duracion_neta, expectedMinutes);
                        return (
                          <tr key={`${grupo.fecha}-${jornada.fichaje_entrada_id ?? index}`} style={{ backgroundColor: theme.bg }}>
                            <td className="px-4 py-2.5 pl-8 text-xs" style={{ color: theme.textSecondary }}>Tramo {index + 1}</td>
                            <td className="px-4 py-2.5 text-xs font-mono font-bold" style={{ color: jornada.entrada ? '#16A34A' : '#CBD5E1' }}>{formatTime(jornada.entrada)}</td>
                            <td className="px-4 py-2.5 text-xs font-mono font-bold" style={{ color: jornada.salida ? '#DC2626' : '#CBD5E1' }}>{formatTime(jornada.salida)}</td>
                            <td className="px-4 py-2.5 text-xs" style={{ color: '#7C3AED' }}>{jornada.permiso ? formatDuration(jornada.duracion_permiso) : '—'}</td>
                            <td className="px-4 py-2.5 text-xs font-bold" style={{ color: jornada.duracion_neta !== null ? (inc ? '#DC2626' : theme.primary) : '#CBD5E1' }}>{formatDuration(jornada.duracion_neta)}</td>
                            <td className="px-4 py-2.5">{renderIncident(inc, jornada)}</td>
                            <td className="px-4 py-2.5">{renderAction(jornada)}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-1.5 px-5 py-3" style={{ borderTop: `1px solid ${theme.border}`, backgroundColor: theme.bg }}>
              <button
                onClick={() => setFichajePage(Math.max(0, safePage - 1))}
                disabled={safePage === 0}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ backgroundColor: safePage === 0 ? 'transparent' : theme.bgCard, color: theme.primary, border: `1px solid ${theme.border}` }}
              >
                ‹
              </button>
              {Array.from({ length: totalPages }, (_, i) => i).map((p) => (
                <button
                  key={p}
                  onClick={() => setFichajePage(p)}
                  className="w-7 h-7 rounded-lg text-xs font-semibold cursor-pointer transition-all"
                  style={{
                    backgroundColor: p === safePage ? theme.primary : theme.bgCard,
                    color: p === safePage ? '#FFFFFF' : theme.textSecondary,
                    border: `1px solid ${p === safePage ? theme.primary : theme.border}`,
                  }}
                >
                  {p + 1}
                </button>
              ))}
              <button
                onClick={() => setFichajePage(Math.min(totalPages - 1, safePage + 1))}
                disabled={safePage === totalPages - 1}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ backgroundColor: safePage === totalPages - 1 ? 'transparent' : theme.bgCard, color: theme.primary, border: `1px solid ${theme.border}` }}
              >
                ›
              </button>
            </div>
          )}
          </>
          );
          })()
        )}
      </div>
      )}

      {/* Vehicle logs table */}
      {viewMode === 'vehiculos' && (
      <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <RefreshCw size={20} className="animate-spin" style={{ color: theme.textSecondary }} />
          </div>
        ) : filteredVehicleLogs.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <Car size={32} style={{ color: theme.border, margin: '0 auto 8px' }} />
            <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>No hay registros de vehículo en este periodo</p>
            <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>Ajusta el rango de fechas para ver registros</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: '720px' }}>
              <thead>
                <tr style={{ backgroundColor: theme.bg, borderBottom: `1px solid ${theme.border}` }}>
                  {['Fecha', 'Vehículo', 'Inicio', 'Fin', 'KM Inicio', 'KM Fin', 'Recorrido', 'Duración'].map((h) => (
                    <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: theme.border }}>
                {filteredVehicleLogs.map((v) => {
                  const kmRecorrido = (v.km_fin != null && v.km_inicio != null) ? v.km_fin - v.km_inicio : null;
                  const veh = v.vehicles;
                  return (
                    <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 text-xs font-medium" style={{ color: theme.textPrimary }}>
                        {new Date(v.fecha_inicio).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                      </td>
                      <td className="px-4 py-3 text-xs" style={{ color: theme.textPrimary }}>
                        <div className="flex items-center gap-1.5">
                          <Car size={12} style={{ color: theme.primary }} />
                          <span className="font-semibold">{veh?.matricula ?? '—'}</span>
                          {veh?.modelo && <span style={{ color: theme.textSecondary }}>{veh.modelo}</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: '#16A34A' }}>{formatTime(v.fecha_inicio)}</td>
                      <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: v.fecha_fin ? '#DC2626' : '#CBD5E1' }}>{formatTime(v.fecha_fin)}</td>
                      <td className="px-4 py-3 text-xs font-mono" style={{ color: theme.textPrimary }}>{v.km_inicio ?? '—'}</td>
                      <td className="px-4 py-3 text-xs font-mono" style={{ color: theme.textPrimary }}>{v.km_fin ?? '—'}</td>
                      <td className="px-4 py-3 text-xs font-bold" style={{ color: kmRecorrido != null ? theme.primary : '#CBD5E1' }}>
                        {kmRecorrido != null ? `${kmRecorrido} km` : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs" style={{ color: theme.textPrimary }}>{formatDuration(v.duracion_minutos)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {/* Correcciones list */}
      {viewMode === 'asistencia' && correcciones.length > 0 && (() => {
        const totalPages = Math.ceil(correcciones.length / CORRECCIONES_PER_PAGE);
        const safePage = Math.min(correccionPage, totalPages - 1);
        const startIdx = safePage * CORRECCIONES_PER_PAGE;
        const pageItems = correcciones.slice(startIdx, startIdx + CORRECCIONES_PER_PAGE);
        return (
        <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
          <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${theme.border}`, backgroundColor: theme.bg }}>
            <FileText size={14} style={{ color: theme.primary }} />
            <h4 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>Mis peticiones de corrección</h4>
            <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: theme.primaryLight, color: theme.primary }}>
              {correcciones.length}
            </span>
          </div>
          <div className="divide-y" style={{ borderColor: theme.border }}>
            {pageItems.map((c) => {
              const estadoColor = c.estado === 'aprobada' ? '#16A34A' : c.estado === 'rechazada' ? '#DC2626' : c.estado === 'anulada' ? '#64748B' : '#D97706';
              const estadoBg = c.estado === 'aprobada' ? '#F0FDF4' : c.estado === 'rechazada' ? '#FEF2F2' : c.estado === 'anulada' ? '#F8FAFC' : '#FFFBEB';
              const estadoBorder = c.estado === 'aprobada' ? '#BBF7D0' : c.estado === 'rechazada' ? '#FECACA' : c.estado === 'anulada' ? '#CBD5E1' : '#FDE68A';
              const estadoLabel = c.estado.charAt(0).toUpperCase() + c.estado.slice(1);
              return (
                <div key={c.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>{c.fecha}</p>
                      <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                        Original: {formatTime(c.entrada_original)} → {formatTime(c.salida_original)} · Propuesta: {formatTime(c.entrada_propuesta)} → {formatTime(c.salida_propuesta)}
                      </p>
                      {c.clasificacion_ausencia && c.clasificacion_ausencia !== 'no_fichado' && (
                        <p className="text-xs mt-1 inline-flex items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#EFF6FF', color: '#2563EB', border: '1px solid #BFDBFE' }}>
                            {c.clasificacion_ausencia === 'dia_libre' ? 'Día libre' : c.clasificacion_ausencia === 'dia_compensado' ? 'Compensatorio' : c.clasificacion_ausencia === 'festivo' ? 'Festivo' : 'Permiso'}
                          </span>
                        </p>
                      )}
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold flex-shrink-0" style={{ backgroundColor: estadoBg, color: estadoColor, border: `1px solid ${estadoBorder}` }}>
                      {estadoLabel}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: theme.textPrimary }}>
                    <span style={{ color: theme.textSecondary }}>Tu incidencia:</span> {c.motivo}
                  </p>
                  {c.respuesta_rrhh && (
                    <p className="text-xs mt-1.5" style={{ color: theme.textPrimary }}>
                      <span style={{ color: theme.textSecondary }}>RRHH:</span> {c.respuesta_rrhh}
                    </p>
                  )}
                  {c.validado_por_nombre && (
                    <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                      Validado por {c.validado_por_nombre} · {formatDateTime(c.validado_at)}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-1.5 px-5 py-3" style={{ borderTop: `1px solid ${theme.border}`, backgroundColor: theme.bg }}>
              <button
                onClick={() => setCorreccionPage(Math.max(0, safePage - 1))}
                disabled={safePage === 0}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ backgroundColor: safePage === 0 ? 'transparent' : theme.bgCard, color: theme.primary, border: `1px solid ${theme.border}` }}
              >
                ‹
              </button>
              {Array.from({ length: totalPages }, (_, i) => i).map((p) => (
                <button
                  key={p}
                  onClick={() => setCorreccionPage(p)}
                  className="w-7 h-7 rounded-lg text-xs font-semibold cursor-pointer transition-all"
                  style={{
                    backgroundColor: p === safePage ? theme.primary : theme.bgCard,
                    color: p === safePage ? '#FFFFFF' : theme.textSecondary,
                    border: `1px solid ${p === safePage ? theme.primary : theme.border}`,
                  }}
                >
                  {p + 1}
                </button>
              ))}
              <button
                onClick={() => setCorreccionPage(Math.min(totalPages - 1, safePage + 1))}
                disabled={safePage === totalPages - 1}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ backgroundColor: safePage === totalPages - 1 ? 'transparent' : theme.bgCard, color: theme.primary, border: `1px solid ${theme.border}` }}
              >
                ›
              </button>
            </div>
          )}
        </div>
        );
      })()}

      {correctionTarget && (
        <CorrectionModal
          jornada={correctionTarget}
          nombreEmpleado={nombreEmpleado}
          empleadoSociedadId={empleadoSociedadId}
          onClose={() => setCorrectionTarget(null)}
          onSaved={loadData}
        />
      )}
    </div>
  );
}
