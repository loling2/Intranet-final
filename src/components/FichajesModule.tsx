import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Clock, Search, RefreshCw, Download, FileText, Calendar,
  AlertTriangle, LogIn, LogOut, ChevronDown, ChevronUp, MapPin, Moon,
} from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { jsPDF } from 'jspdf';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import { Pagination, paginate, totalPages as calcTotalPages } from './Pagination';
import { getOrCreateDeviceKey, getDeviceInfo } from '../lib/deviceKey';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Fichaje {
  id: string;
  empleado_id: string | null;
  nombre_empleado: string;
  fecha: string;
  timestamp: string;
  tipo_evento: 'entrada' | 'salida' | 'pausa_inicio' | 'pausa_fin' | 'permiso' | 'permiso_fin';
  metodo: string | null;
  es_manual: boolean;
  nota_correccion: string | null;
  ubicacion: string | null;
  dispositivo: string | null;
  user_agent: string | null;
  timestamp_corregido: string | null;
  motivo_correccion: string | null;
  corregido_por: string | null;
  corregido_at: string | null;
}

interface JornadaResumen {
  nombre: string;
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
  dispositivo: string | null;
  ubicacion: string | null;
  empleado_id: string | null;
  es_nocturno: boolean;
}

interface Empleado {
  id: string;
  user_id: string | null;
  nombre: string;
  id_sociedad: string | null;
  centro_trabajo: string | null;
  centro_id: string | null;
  horas_diarias: number | null;
}

interface Sociedad { id: string; nombre: string; }
interface Centro { id: string; nombre: string; id_sociedad: string; }

// ── Constants ────────────────────────────────────────────────────────────────

const TIPO_LABELS: Record<string, { label: string; color: string; bg: string; border: string }> = {
  entrada:      { label: 'Entrada',       color: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0' },
  salida:       { label: 'Salida',        color: '#DC2626', bg: '#FEF2F2', border: '#FECACA' },
  pausa_inicio: { label: 'Descanso',      color: '#D97706', bg: '#FFFBEB', border: '#FDE68A' },
  pausa_fin:    { label: 'Fin descanso',  color: '#0369A1', bg: '#EFF6FF', border: '#BFDBFE' },
  permiso:      { label: 'Permiso',       color: '#7C3AED', bg: '#F5F3FF', border: '#DDD6FE' },
  permiso_fin:  { label: 'Fin permiso',   color: '#6D28D9', bg: '#EDE9FE', border: '#C4B5FD' },
};

// Returns the effective timestamp: corrected time if it exists, else original
function effectiveTs(f: Fichaje): string {
  return f.timestamp_corregido ?? f.timestamp;
}

const TOLERANCE_MIN = 20; // ±20 minutes tolerance for correct fichaje

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(minutes: number | null) {
  if (minutes === null || minutes < 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function isIncident(minutes: number | null, expectedMinutes: number = 8 * 60) {
  if (minutes === null) return false;
  const min = expectedMinutes - TOLERANCE_MIN;
  const max = expectedMinutes + TOLERANCE_MIN;
  return minutes > max || minutes < min;
}

function incidentType(minutes: number | null, expectedMinutes: number = 8 * 60): 'excess' | 'deficit' | null {
  if (minutes === null) return null;
  const min = expectedMinutes - TOLERANCE_MIN;
  const max = expectedMinutes + TOLERANCE_MIN;
  if (minutes > max) return 'excess';
  if (minutes < min) return 'deficit';
  return null;
}

function buildResumenes(fichajes: Fichaje[]): JornadaResumen[] {
  const sorted = [...fichajes].sort((a, b) => effectiveTs(a).localeCompare(effectiveTs(b)));

  // Group all events by employee
  const byEmployee = new Map<string, Fichaje[]>();
  for (const f of sorted) {
    const empKey = f.empleado_id ?? f.nombre_empleado;
    if (!byEmployee.has(empKey)) byEmployee.set(empKey, []);
    byEmployee.get(empKey)!.push(f);
  }

  const resumenes: JornadaResumen[] = [];

  for (const [, empEvents] of byEmployee) {
    const events = [...empEvents].sort((a, b) => effectiveTs(a).localeCompare(effectiveTs(b)));
    const nombre = events[0]?.nombre_empleado ?? '';
    const empleado_id = events[0]?.empleado_id ?? null;

    // ── Pair entradas with salidas chronologically ──
    // Each entrada is matched with the next salida that comes after it in time,
    // regardless of calendar day. This correctly handles consecutive night shifts:
    //   Lun 22:00 → Mar 07:00  (shift 1)
    //   Mar 22:00 → Mié 07:00  (shift 2)
    // The 07:00 salida on Tuesday belongs to shift 1, NOT shift 2.
    const pairs: { entrada: Fichaje; salida: Fichaje | null }[] = [];
    let currentEntrada: Fichaje | null = null;

    for (const f of events) {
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
      const pausaInicioEv = events.find((f) =>
        f.tipo_evento === 'pausa_inicio' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
      const pausaFinEv = events.find((f) =>
        f.tipo_evento === 'pausa_fin' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
      const permisoEv = events.find((f) =>
        f.tipo_evento === 'permiso' && effectiveTs(f) >= entradaEff && (!salidaEff || effectiveTs(f) <= salidaEff));
      const permisoFinEv = events.find((f) =>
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
        nombre,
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
        dispositivo: entradaF.dispositivo ?? salidaF?.dispositivo ?? null,
        ubicacion: entradaF.ubicacion ?? salidaF?.ubicacion ?? null,
        empleado_id,
        es_nocturno: isNocturno,
      });
    }
  }

  return resumenes.sort((a, b) => {
    const d = b.fecha.localeCompare(a.fecha);
    return d !== 0 ? d : a.nombre.localeCompare(b.nombre);
  });
}

// Agrupa las jornadas de un mismo empleado y fecha en una sola fila,
// sumando las horas. Solo se usa en la tabla "Resumen diario"; el resto
// de vistas y exportaciones siguen usando las jornadas individuales.
function agruparPorDia(resumenes: JornadaResumen[]): JornadaResumen[] {
  const byDay = new Map<string, JornadaResumen>();
  for (const r of resumenes) {
    const key = `${r.empleado_id ?? r.nombre}|${r.fecha}`;
    const cur = byDay.get(key);
    if (!cur) { byDay.set(key, { ...r }); continue; }
    const antes = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a.localeCompare(b) <= 0 ? a : b);
    const despues = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a.localeCompare(b) >= 0 ? a : b);
    cur.entrada = antes(cur.entrada, r.entrada);
    cur.salida = despues(cur.salida, r.salida);
    cur.entrada_original = cur.entrada_original ?? r.entrada_original;
    cur.salida_original = cur.salida_original ?? r.salida_original;
    cur.entrada_corregida = cur.entrada_corregida || r.entrada_corregida;
    cur.salida_corregida = cur.salida_corregida || r.salida_corregida;
    cur.motivo_correccion = cur.motivo_correccion ?? r.motivo_correccion;
    cur.pausa_inicio = antes(cur.pausa_inicio, r.pausa_inicio);
    cur.pausa_fin = despues(cur.pausa_fin, r.pausa_fin);
    cur.permiso = antes(cur.permiso, r.permiso);
    cur.permiso_fin = despues(cur.permiso_fin, r.permiso_fin);
    cur.duracion_permiso = (cur.duracion_permiso ?? r.duracion_permiso) === null
      ? null
      : (cur.duracion_permiso ?? 0) + (r.duracion_permiso ?? 0);
    cur.duracion_bruta = (cur.duracion_bruta ?? r.duracion_bruta) === null
      ? null
      : (cur.duracion_bruta ?? 0) + (r.duracion_bruta ?? 0);
    cur.duracion_neta = (cur.duracion_neta ?? r.duracion_neta) === null
      ? null
      : (cur.duracion_neta ?? 0) + (r.duracion_neta ?? 0);
    cur.dispositivo = cur.dispositivo ?? r.dispositivo;
    cur.ubicacion = cur.ubicacion ?? r.ubicacion;
    cur.es_nocturno = cur.es_nocturno || r.es_nocturno;
  }
  return [...byDay.values()].sort((a, b) => {
    const d = b.fecha.localeCompare(a.fecha);
    return d !== 0 ? d : a.nombre.localeCompare(b.nombre);
  });
}

function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getWeekRange(date: string): { start: string; end: string } {
  const [year, month, dayOfMonth] = date.split('-').map(Number);
  const d = new Date(year, month - 1, dayOfMonth);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start: localDateStr(monday),
    end: localDateStr(sunday),
  };
}

function getMonthRange(date: string): { start: string; end: string } {
  const [year, month] = date.split('-').map(Number);
  const d = new Date(year, month - 1, 1);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return {
    start: localDateStr(first),
    end: localDateStr(last),
  };
}

function getYearRange(date: string): { start: string; end: string } {
  const [year] = date.split('-').map(Number);
  return {
    start: `${year}-01-01`,
    end: `${year}-12-31`,
  };
}

function sumMinutesInRange(resumenes: JornadaResumen[], start: string, end: string): number {
  return resumenes
    .filter((r) => r.fecha >= start && r.fecha <= end)
    .reduce((acc, r) => acc + (r.duracion_neta ?? 0), 0);
}

// ── Export helpers ───────────────────────────────────────────────────────────

function exportExcel(resumenes: JornadaResumen[], expectedFn?: (empId: string | null) => number, workerResumenes?: JornadaResumen[], workerName?: string) {
  const headerStyle = {
    font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'center' as const, vertical: 'center' as const },
    border: {
      top: { style: 'thin', color: { rgb: '334155' } },
      bottom: { style: 'thin', color: { rgb: '334155' } },
      left: { style: 'thin', color: { rgb: '334155' } },
      right: { style: 'thin', color: { rgb: '334155' } },
    },
  };
  const cellStyle = {
    font: { sz: 10, color: { rgb: '1E293B' } },
    border: {
      top: { style: 'thin', color: { rgb: 'E2E8F0' } },
      bottom: { style: 'thin', color: { rgb: 'E2E8F0' } },
      left: { style: 'thin', color: { rgb: 'E2E8F0' } },
      right: { style: 'thin', color: { rgb: 'E2E8F0' } },
    },
  };
  const incidentStyle = {
    ...cellStyle,
    font: { sz: 10, bold: true, color: { rgb: 'DC2626' } },
    fill: { fgColor: { rgb: 'FEF2F2' } },
  };
  const okStyle = {
    ...cellStyle,
    font: { sz: 10, color: { rgb: '16A34A' } },
    fill: { fgColor: { rgb: 'F0FDF4' } },
  };

  const headers = ['Empleado', 'Fecha', 'Entrada', 'Salida', 'Pausa inicio', 'Pausa fin', 'Permiso', 'Horas Totales', 'Incidencia', 'Turno', 'Dispositivo', 'Ubicación'];
  const aoa: (string | number)[][] = [headers];

  resumenes.forEach((r) => {
    const exp = expectedFn ? expectedFn(r.empleado_id) : 8 * 60;
    const inc = incidentType(r.duracion_neta, exp);
    const expH = (exp / 60).toFixed(2);
    aoa.push([
      r.nombre, r.fecha,
      formatTime(r.entrada), formatTime(r.salida),
      formatTime(r.pausa_inicio), formatTime(r.pausa_fin),
      r.permiso ? formatTime(r.permiso) : '—',
      formatDuration(r.duracion_neta),
      inc === 'excess' ? `Exceso (>${expH}h)` : inc === 'deficit' ? `Déficit (<${expH}h)` : '—',
      r.es_nocturno ? 'Nocturno' : '—',
      r.dispositivo ?? '—', r.ubicacion ?? '—',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 28 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 },
    { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 10 }, { wch: 18 }, { wch: 22 },
  ];

  // Style header row
  for (let c = 0; c < headers.length; c++) {
    const ref = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[ref]) ws[ref].s = headerStyle;
  }

  // Style data rows — highlight incidents
  for (let r = 1; r < aoa.length; r++) {
    const incCell = ws[XLSX.utils.encode_cell({ r, c: 8 })];
    const val = incCell?.v as string;
    const isInc = val && val !== '—';
    for (let c = 0; c < headers.length; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (ws[ref]) ws[ref].s = isInc ? incidentStyle : cellStyle;
    }
    // Hours column green if ok
    if (!isInc) {
      const hRef = XLSX.utils.encode_cell({ r, c: 7 });
      if (ws[hRef]) ws[hRef].s = okStyle;
    }
    // Night shift badge
    const nRef = XLSX.utils.encode_cell({ r, c: 9 });
    if (nRef && ws[nRef]?.v === 'Nocturno') {
      ws[nRef].s = { ...cellStyle, font: { sz: 10, bold: true, color: { rgb: '312E81' } }, fill: { fgColor: { rgb: 'E0E7FF' } } };
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Fichajes');

  // ── Period totals sheet ──
  const baseResumenes = workerResumenes ?? [];
  const todayStr = localDateStr(new Date());
  const wRange = getWeekRange(todayStr);
  const mRange = getMonthRange(todayStr);
  const yRange = getYearRange(todayStr);
  const wMin = sumMinutesInRange(baseResumenes, wRange.start, wRange.end);
  const mMin = sumMinutesInRange(baseResumenes, mRange.start, mRange.end);
  const yMin = sumMinutesInRange(baseResumenes, yRange.start, yRange.end);

  const totalsAoa: (string | number)[][] = [
    ['Resumen de Horas Acumuladas', '', ''],
    [workerName ? `Trabajador: ${workerName}` : 'Selecciona un trabajador para ver sus horas', '', ''],
    ['', '', ''],
    ['Periodo', 'Rango', 'Horas Totales'],
    ['Semana actual (Lun–Dom)', `${wRange.start} → ${wRange.end}`, formatDuration(wMin)],
    ['Mes actual', `${mRange.start} → ${mRange.end}`, formatDuration(mMin)],
    ['Año actual', `${yRange.start} → ${yRange.end}`, formatDuration(yMin)],
  ];
  const totalsWs = XLSX.utils.aoa_to_sheet(totalsAoa);
  totalsWs['!cols'] = [{ wch: 30 }, { wch: 28 }, { wch: 16 }];
  totalsWs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 2 } }];
  // Style title
  const titleRef = XLSX.utils.encode_cell({ r: 0, c: 0 });
  if (totalsWs[titleRef]) totalsWs[titleRef].s = { font: { bold: true, sz: 14, color: { rgb: '0F172A' } }, alignment: { horizontal: 'center' as const } };
  // Style worker name row
  const workerRef = XLSX.utils.encode_cell({ r: 1, c: 0 });
  if (totalsWs[workerRef]) totalsWs[workerRef].s = { font: { bold: true, sz: 11, color: { rgb: '0369A1' } }, alignment: { horizontal: 'center' as const } };
  // Style header row
  for (let c = 0; c < 3; c++) {
    const ref = XLSX.utils.encode_cell({ r: 3, c });
    if (totalsWs[ref]) totalsWs[ref].s = headerStyle;
  }
  // Style data rows
  const rowColors = ['0369A1', '16A34A', 'D97706'];
  for (let r = 4; r < 7; r++) {
    for (let c = 0; c < 3; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (totalsWs[ref]) totalsWs[ref].s = {
        font: { sz: 10, bold: c === 2, color: { rgb: c === 0 ? rowColors[r - 4] : '1E293B' } },
        border: {
          top: { style: 'thin', color: { rgb: 'E2E8F0' } },
          bottom: { style: 'thin', color: { rgb: 'E2E8F0' } },
          left: { style: 'thin', color: { rgb: 'E2E8F0' } },
          right: { style: 'thin', color: { rgb: 'E2E8F0' } },
        },
      };
    }
  }

  XLSX.utils.book_append_sheet(wb, totalsWs, 'Resumen Horas');
  XLSX.writeFile(wb, `fichajes_${new Date().toISOString().split('T')[0]}.xlsx`);
}

function exportIncidentPDF(resumenes: JornadaResumen[], desde: string, hasta: string, expectedFn?: (empId: string | null) => number, workerName?: string) {
  const incidents = resumenes.filter((r) => isIncident(r.duracion_neta, expectedFn ? expectedFn(r.empleado_id) : 8 * 60));
  const fechaGen = new Date().toLocaleString('es-ES');

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text('Informe de Incidencias de Fichaje', margin, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generado el ${fechaGen}`, pageW - margin, 18, { align: 'right' });
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 22, pageW - margin, 22);

  let y = 30;
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text(`Periodo: ${desde || '—'} → ${hasta || '—'}`, margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(220, 38, 38);
  doc.text(`Total incidencias: ${incidents.length}`, pageW - margin, y, { align: 'right' });
  y += 6;
  if (workerName) {
    doc.setFontSize(10);
    doc.setTextColor(3, 105, 161);
    doc.text(`Trabajador: ${workerName}`, margin, y);
    y += 6;
  }
  y += 4;

  if (incidents.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(12);
    doc.setTextColor(148, 163, 184);
    doc.text('No hay incidencias en el periodo seleccionado.', margin, y + 6);
  } else {
    const colW = [78, 25, 22, 22, 30, 96];
    const headers = ['Empleado', 'Fecha', 'Entrada', 'Salida', 'Horas Totales', 'Tipo Incidencia'];

    const drawHeader = () => {
      doc.setFillColor(15, 23, 42);
      doc.rect(margin, y, contentW, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      let x = margin + 2;
      headers.forEach((h, i) => {
        doc.text(h, x, y + 5.5);
        x += colW[i];
      });
      y += 8;
    };

    drawHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);

    incidents.forEach((r, idx) => {
      if (y > pageH - 18) { doc.addPage(); y = margin; drawHeader(); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); }
      const exp = expectedFn ? expectedFn(r.empleado_id) : 8 * 60;
      const inc = incidentType(r.duracion_neta, exp);
      const expH = (exp / 60).toFixed(2);
      const incText = inc === 'excess' ? `Exceso (>${expH}h)` : `Déficit (<${expH}h)`;
      const incColor: [number, number, number] = inc === 'excess' ? [220, 38, 38] : [217, 119, 6];

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 7, 'F');
      }
      doc.setTextColor(30, 41, 59);
      let x = margin + 2;
      const vals = [
        String(r.nombre).slice(0, 42),
        r.fecha,
        formatTime(r.entrada),
        formatTime(r.salida),
        formatDuration(r.duracion_neta),
        incText,
      ];
      vals.forEach((v, i) => {
        if (i === 5) doc.setTextColor(...incColor);
        else doc.setTextColor(30, 41, 59);
        doc.setFont('helvetica', i >= 4 ? 'bold' : 'normal');
        doc.text(String(v), x, y + 5);
        x += colW[i];
      });
      y += 7;
    });
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`Documento generado automáticamente · ${fechaGen}`, pageW / 2, pageH - 8, { align: 'center' });
  }

  doc.save(`informe_incidencias_${new Date().toISOString().split('T')[0]}.pdf`);
}

interface CorreccionAprobada {
  empleado_id: string | null;
  nombre_empleado: string;
  fecha: string;
  entrada_propuesta: string | null;
  salida_propuesta: string | null;
  clasificacion_ausencia: string | null;
}

function mergeCorreccionesIntoFichajes(fichajes: Fichaje[], correcciones: CorreccionAprobada[]): Fichaje[] {
  const result = fichajes.map((f) => ({ ...f }));

  for (const c of correcciones) {
    if (!c.empleado_id) continue;

    const dayIndexes = result
      .map((f, index) => ({ f, index }))
      .filter(({ f }) => f.empleado_id === c.empleado_id && f.fecha === c.fecha);
    const entradaIndex = dayIndexes.find(({ f }) => f.tipo_evento === 'entrada')?.index;
    const salidaIndexes = dayIndexes.filter(({ f }) => f.tipo_evento === 'salida').map(({ index }) => index);
    const salidaIndex = salidaIndexes[salidaIndexes.length - 1];

    if (c.entrada_propuesta && entradaIndex !== undefined) {
      result[entradaIndex] = {
        ...result[entradaIndex],
        timestamp_corregido: c.entrada_propuesta,
        nota_correccion: 'Entrada corregida aprobada',
      };
    } else if (c.entrada_propuesta) {
      result.push({
        id: `corr-ent-${c.empleado_id}-${c.fecha}`,
        empleado_id: c.empleado_id,
        nombre_empleado: c.nombre_empleado,
        fecha: c.fecha,
        timestamp: c.entrada_propuesta,
        tipo_evento: 'entrada',
        metodo: 'correccion',
        es_manual: true,
        nota_correccion: 'Entrada añadida por corrección aprobada',
        ubicacion: null,
        dispositivo: null,
        user_agent: null,
        timestamp_corregido: null,
        motivo_correccion: null,
        corregido_por: null,
        corregido_at: null,
      });
    }

    if (c.salida_propuesta && salidaIndex !== undefined) {
      result[salidaIndex] = {
        ...result[salidaIndex],
        timestamp_corregido: c.salida_propuesta,
        nota_correccion: 'Salida corregida aprobada',
      };
    } else if (c.salida_propuesta) {
      result.push({
        id: `corr-sal-${c.empleado_id}-${c.fecha}`,
        empleado_id: c.empleado_id,
        nombre_empleado: c.nombre_empleado,
        fecha: c.fecha,
        timestamp: c.salida_propuesta,
        tipo_evento: 'salida',
        metodo: 'correccion',
        es_manual: true,
        nota_correccion: 'Salida añadida por corrección aprobada',
        ubicacion: null,
        dispositivo: null,
        user_agent: null,
        timestamp_corregido: null,
        motivo_correccion: null,
        corregido_por: null,
        corregido_at: null,
      });
    }
  }

  return result;
}

async function exportHoursPDF(
  empleados: Empleado[],
  allFichajes: Fichaje[],
  correcciones: CorreccionAprobada[],
) {
  const today = localDateStr(new Date());
  const weekRange = getWeekRange(today);
  const monthRange = getMonthRange(today);
  const yearRange = getYearRange(today);
  const fechaGen = new Date().toLocaleString('es-ES');

  const mergedFichajes = mergeCorreccionesIntoFichajes(allFichajes, correcciones);
  const allResumenes = buildResumenes(mergedFichajes);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;
  const colW = [contentW - 135, 45, 45, 45];
  let y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text('INFORME DE HORAS', margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generado el ${fechaGen}`, pageW - margin, y, { align: 'right' });
  y += 8;
  doc.setFontSize(10);
  doc.text(`Semana actual: ${weekRange.start} → ${weekRange.end} · Mes: ${monthRange.start} → ${monthRange.end} · Año: ${yearRange.start} → ${yearRange.end}`, margin, y);
  y += 7;

  const drawHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 9, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    const headers = ['Trabajador', 'Horas semanales', 'Horas mensuales', 'Horas anuales'];
    let x = margin + 3;
    headers.forEach((header, index) => {
      doc.text(header, x, y + 6);
      x += colW[index];
    });
    y += 9;
  };

  drawHeader();
  empleados.forEach((empleado, index) => {
    if (y > pageH - 20) {
      doc.addPage();
      y = margin;
      drawHeader();
    }
    const workerResumenes = allResumenes.filter((r) => r.empleado_id === empleado.id);
    const weekMinutes = sumMinutesInRange(workerResumenes, weekRange.start, weekRange.end);
    const monthMinutes = sumMinutesInRange(workerResumenes, monthRange.start, monthRange.end);
    const yearMinutes = sumMinutesInRange(workerResumenes, yearRange.start, yearRange.end);

    if (index % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, 8, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    const values = [empleado.nombre, formatDuration(weekMinutes), formatDuration(monthMinutes), formatDuration(yearMinutes)];
    let x = margin + 3;
    values.forEach((value, valueIndex) => {
      doc.setFont('helvetica', valueIndex === 0 ? 'bold' : 'normal');
      doc.text(value, x, y + 5);
      x += colW[valueIndex];
    });
    y += 8;
  });

  if (empleados.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(11);
    doc.setTextColor(148, 163, 184);
    doc.text('No hay trabajadores que coincidan con los filtros seleccionados.', margin, y + 7);
  }

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`Documento generado automáticamente · ${fechaGen}`, pageW / 2, pageH - 8, { align: 'center' });
  }

  doc.save(`informe_horas_${today}.pdf`);
}

// Fetch fichajes for a date range only. Role scoping (RRHH/admin see everyone,
// supervisors/coordinadores only their assigned workers) is enforced by the
// database policies, so no client-side assignment lookup is needed.
async function fetchFichajesRango(desde: string, hasta: string, empleadoId: string, empleadoIds: string[] | null = null): Promise<Fichaje[]> {
  let query = supabase
    .from('fichajes')
    .select('*')
    .gte('fecha', desde)
    .lte('fecha', hasta)
    .order('timestamp', { ascending: false });
  if (empleadoId) {
    query = query.eq('empleado_id', empleadoId);
  } else if (empleadoIds) {
    if (empleadoIds.length === 0) return [];
    query = query.in('empleado_id', empleadoIds);
  }

  const pageSize = 1000;
  const all: Fichaje[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as Fichaje[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function fetchCorreccionesAprobadas(desde: string, hasta: string, empleadoId: string, empleadoIds: string[] | null = null): Promise<CorreccionAprobada[]> {
  let query = supabase
    .from('fichajes_correcciones')
    .select('empleado_id,nombre_empleado,fecha,entrada_propuesta,salida_propuesta,clasificacion_ausencia')
    .eq('estado', 'aprobada')
    .gte('fecha', desde)
    .lte('fecha', hasta);
  if (empleadoId) {
    query = query.eq('empleado_id', empleadoId);
  } else if (empleadoIds) {
    if (empleadoIds.length === 0) return [];
    query = query.in('empleado_id', empleadoIds);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as unknown as CorreccionAprobada[];
}

// ── Clock In/Out Panel ───────────────────────────────────────────────────────

interface ClockPanelProps {
  profile: { id: string; nombre: string };
  onChanged: () => void;
}

function ClockPanel({ profile, onChanged }: ClockPanelProps) {
  const [todayLogs, setTodayLogs] = useState<Fichaje[]>([]);
  const [yesterdayLogs, setYesterdayLogs] = useState<Fichaje[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deviceAuthorized, setDeviceAuthorized] = useState(true);

  const loadToday = useCallback(async (): Promise<Fichaje[]> => {
    const today = localDateStr(new Date());
    const yesterday = localDateStr(new Date(Date.now() - 86400000));
    const [todayRes, yesterdayRes] = await Promise.all([
      supabase.from('fichajes').select('*').eq('empleado_id', profile.id).eq('fecha', today).order('timestamp', { ascending: true }),
      supabase.from('fichajes').select('*').eq('empleado_id', profile.id).eq('fecha', yesterday).order('timestamp', { ascending: true }),
    ]);
    const tLogs = (todayRes.data ?? []) as Fichaje[];
    const yLogs = (yesterdayRes.data ?? []) as Fichaje[];
    setTodayLogs(tLogs);
    setYesterdayLogs(yLogs);
    return tLogs;
  }, [profile.id]);

  useEffect(() => { loadToday(); }, [loadToday]);

  // Check device authorization on mount
  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc('kiosk_check_device_by_profile', {
        p_device_key: getOrCreateDeviceKey(),
        p_user_profile_id: profile.id,
      });
      setDeviceAuthorized(data?.authorized ?? false);
    })();
  }, [profile.id]);

  const relevantLogs = todayLogs.filter((f) => f.tipo_evento === 'entrada' || f.tipo_evento === 'salida');
  const yesterdayRelevant = yesterdayLogs.filter((f) => f.tipo_evento === 'entrada' || f.tipo_evento === 'salida');
  const allRelevant = [...yesterdayRelevant, ...relevantLogs];
  const lastEvent = allRelevant.length > 0 ? allRelevant[allRelevant.length - 1].tipo_evento : null;
  const lastEventTs = allRelevant.length > 0 ? new Date(allRelevant[allRelevant.length - 1].timestamp_corregido ?? allRelevant[allRelevant.length - 1].timestamp) : null;
  const nightShiftOpen = lastEvent === 'entrada' && lastEventTs && (Date.now() - lastEventTs.getTime()) <= 16 * 3600000;
  const canEntrada = !lastEvent || lastEvent === 'salida' || (lastEvent === 'entrada' && !nightShiftOpen);
  const canSalida = lastEvent === 'entrada';

  // Permiso state: if the last permiso event has no matching permiso_fin, we're "in permiso"
  const permisoLogs = todayLogs.filter((f) => f.tipo_evento === 'permiso' || f.tipo_evento === 'permiso_fin');
  const inPermiso = permisoLogs.length > 0 && permisoLogs[permisoLogs.length - 1].tipo_evento === 'permiso';

  // Calculate total worked minutes from pairs (using corrected time if available)
  const entradas = relevantLogs.filter((f) => f.tipo_evento === 'entrada').map((f) => f.timestamp_corregido ?? f.timestamp);
  const salidas = relevantLogs.filter((f) => f.tipo_evento === 'salida').map((f) => f.timestamp_corregido ?? f.timestamp);
  let totalMinHoy = 0;
  const pairs = Math.min(entradas.length, salidas.length);
  for (let i = 0; i < pairs; i++) {
    const diff = new Date(salidas[i]).getTime() - new Date(entradas[i]).getTime();
    if (diff > 0) totalMinHoy += Math.round(diff / 60000);
  }

  // Calculate permiso minutes if both start and end exist
  let totalMinPermiso = 0;
  const permisoInicio = permisoLogs.find((f) => f.tipo_evento === 'permiso');
  const permisoFin = permisoLogs.find((f) => f.tipo_evento === 'permiso_fin');
  if (permisoInicio && permisoFin) {
    const effInicio = permisoInicio.timestamp_corregido ?? permisoInicio.timestamp;
    const effFin = permisoFin.timestamp_corregido ?? permisoFin.timestamp;
    const pDiff = new Date(effFin).getTime() - new Date(effInicio).getTime();
    if (pDiff > 0) totalMinPermiso = Math.round(pDiff / 60000);
  }

  const handleClock = async (tipo: 'entrada' | 'salida' | 'permiso' | 'permiso_fin') => {
    setError(''); setSuccess('');
    if (tipo === 'entrada' && !canEntrada) {
      setError('Debes fichar la salida antes de registrar una nueva entrada.');
      return;
    }
    if (tipo === 'salida' && !canSalida) {
      setError('Debes fichar la entrada antes de registrar la salida.');
      return;
    }
    if (tipo === 'permiso' && inPermiso) {
      setError('Ya tienes un permiso en curso. Ficha el fin del permiso primero.');
      return;
    }
    if (tipo === 'permiso_fin' && !inPermiso) {
      setError('No hay un permiso en curso para finalizar.');
      return;
    }
    setLoading(true);
    try {
      const { data: emp } = await supabase
        .from('empleados')
        .select('id')
        .eq('user_id', profile.id)
        .maybeSingle();

      const [ubicacion] = await Promise.all([getGeolocation()]);
      // Mobile fichajes must always include the GPS position
      if (!ubicacion) {
        setError(`No se pudo obtener tu ubicación GPS. Sin ubicación no se puede registrar la ${tipo === 'entrada' ? 'entrada' : 'salida'}.`);
        setLoading(false);
        return;
      }

      const { data: rpcData, error: rpcErr } = await supabase.rpc('web_register_fichaje', {
        p_tipo_evento: tipo,
        p_latitud: ubicacion.lat,
        p_longitud: ubicacion.lon,
        p_ubicacion: ubicacion.text,
        p_dispositivo: getDeviceInfo(),
        p_user_agent: navigator.userAgent,
        p_device_key: getOrCreateDeviceKey(),
        p_es_manual: false,
      });
      if (rpcErr || !rpcData || rpcData.length === 0) {
        const msg = rpcData?.[0]?.error_msg || rpcErr?.message || 'Error al fichar';
        throw new Error(msg);
      }
      const rpcResult = rpcData[0] as { success: boolean; tipo: string; nombre_empleado: string; error_msg: string };
      if (!rpcResult.success) {
        const msg = rpcResult.error_msg || 'Error al fichar';
        if (msg === 'DEVICE_NOT_AUTHORIZED') {
          throw new Error('Dispositivo no autorizado. Contacta con RRHH para registrar este dispositivo.');
        } else if (msg === 'LOCATION_REQUIRED') {
          throw new Error(`No se pudo obtener tu ubicación GPS. Sin ubicación no se puede registrar la ${tipo === 'entrada' ? 'entrada' : 'salida'}.`);
        } else if (msg === 'PIN_INCORRECTO') {
          throw new Error('PIN incorrecto.');
        } else {
          throw new Error(msg);
        }
      }
      const actualTipo = rpcResult.tipo || tipo;
      const tipoLabel = actualTipo === 'entrada' ? 'entrada' : actualTipo === 'salida' ? 'salida' : actualTipo === 'permiso' ? 'inicio de permiso' : 'fin de permiso';
      const updatedLogs = await loadToday();
      if (actualTipo === 'salida') {
        const updatedEntradas = updatedLogs.filter((f) => f.tipo_evento === 'entrada').map((f) => f.timestamp_corregido ?? f.timestamp);
        const updatedSalidas = updatedLogs.filter((f) => f.tipo_evento === 'salida').map((f) => f.timestamp_corregido ?? f.timestamp);
        const workedMinutes = updatedSalidas.reduce((total, salida, index) => {
          const entrada = updatedEntradas[index];
          const minutes = entrada ? Math.round((new Date(salida).getTime() - new Date(entrada).getTime()) / 60000) : 0;
          return total + (minutes > 0 ? minutes : 0);
        }, 0);
        setSuccess(`Salida registrada. Horas totales: ${formatDuration(workedMinutes)}.`);
      } else {
        setSuccess(`Fichaje de ${tipoLabel} registrado.`);
      }
      onChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al fichar');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold" style={{ color: '#0F172A' }}>Mi Fichaje de Hoy</h3>
        <div className="flex gap-2">
          {totalMinPermiso > 0 && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg" style={{ backgroundColor: '#F5F3FF', color: '#7C3AED' }}>
              {formatDuration(totalMinPermiso)} permiso
            </span>
          )}
          {totalMinHoy > 0 && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg" style={{ backgroundColor: '#EFF6FF', color: '#0369A1' }}>
              {formatDuration(totalMinHoy)} trabajadas
            </span>
          )}
        </div>
      </div>

      {/* Timeline of today's fichajes */}
      {relevantLogs.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {relevantLogs.map((f, i) => (
            <div key={f.id} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg"
              style={{
                backgroundColor: f.tipo_evento === 'entrada' ? '#F0FDF4' : '#FEF2F2',
                border: `1px solid ${f.tipo_evento === 'entrada' ? '#BBF7D0' : '#FECACA'}`,
              }}>
              {f.tipo_evento === 'entrada'
                ? <LogIn size={11} style={{ color: '#16A34A' }} />
                : <LogOut size={11} style={{ color: '#DC2626' }} />}
              <span className="text-xs font-mono font-bold"
                style={{ color: f.tipo_evento === 'entrada' ? '#16A34A' : '#DC2626' }}>
                {formatTime(f.timestamp_corregido ?? f.timestamp)}
                {f.timestamp_corregido && (
                  <span className="ml-1 inline-flex items-center px-1 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }} title={`Original: ${formatTime(f.timestamp)}`}>corr.</span>
                )}
              </span>
              {i > 0 && i % 2 === 1 && (
                <span className="text-xs ml-1" style={{ color: '#94A3B8' }}>
                  ({formatDuration(Math.round((new Date(f.timestamp_corregido ?? f.timestamp).getTime() - new Date(relevantLogs[i - 1].timestamp_corregido ?? relevantLogs[i - 1].timestamp).getTime()) / 60000))})
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 px-3 py-2 rounded-lg mb-3" style={{ backgroundColor: '#1E1B4B', border: '1px solid #312E81', display: nightShiftOpen ? 'flex' : 'none' }}>
        <Moon size={13} style={{ color: '#A5B4FC' }} />
        <p className="text-xs" style={{ color: '#A5B4FC' }}>Turno nocturno abierto. El próximo fichaje se registrará como salida.</p>
      </div>

      <div className="flex items-center gap-2 px-3 py-2 rounded-lg mb-3" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', display: error ? 'flex' : 'none' }}>
        <AlertTriangle size={13} style={{ color: '#DC2626' }} />
        <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
      </div>
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg mb-3" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0', display: success ? 'flex' : 'none' }}>
        <Clock size={13} style={{ color: '#16A34A' }} />
        <p className="text-xs" style={{ color: '#16A34A' }}>{success}</p>
      </div>

      <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg mb-3" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', display: !deviceAuthorized ? 'flex' : 'none' }}>
        <AlertTriangle size={13} style={{ color: '#DC2626', flexShrink: 0, marginTop: 1 }} />
        <p className="text-xs" style={{ color: '#DC2626' }}>Este dispositivo no está autorizado para fichar. Contacta con RRHH para registrar este dispositivo.</p>
      </div>

      <div className="flex gap-3">
        <button
          onClick={() => handleClock('entrada')}
          disabled={loading || !canEntrada || !deviceAuthorized}
          className="flex-1 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ backgroundColor: canEntrada && deviceAuthorized ? '#16A34A' : '#E2E8F0', color: canEntrada && deviceAuthorized ? '#FFFFFF' : '#94A3B8' }}
        >
          <LogIn size={14} />
          Fichar Entrada
        </button>
        <button
          onClick={() => handleClock('salida')}
          disabled={loading || !canSalida || !deviceAuthorized}
          className="flex-1 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ backgroundColor: canSalida && deviceAuthorized ? '#DC2626' : '#E2E8F0', color: canSalida && deviceAuthorized ? '#FFFFFF' : '#94A3B8' }}
        >
          <LogOut size={14} />
          Fichar Salida
        </button>
      </div>
      <button
        onClick={() => handleClock(inPermiso ? 'permiso_fin' : 'permiso')}
        disabled={loading || !deviceAuthorized}
        className="w-full mt-2 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        style={{
          backgroundColor: deviceAuthorized ? (inPermiso ? '#6D28D9' : '#7C3AED') : '#E2E8F0',
          color: deviceAuthorized ? '#FFFFFF' : '#94A3B8',
        }}
      >
        {inPermiso ? 'Finalizar Permiso' : 'Fichar Permiso'}
      </button>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

function UbicacionCell({ value }: { value: string | null }) {
  if (!value) return <span style={{ color: '#CBD5E1' }}>—</span>;
  const mapsUrl = `https://www.google.com/maps?q=${encodeURIComponent(value)}`;
  return (
    <span className="flex items-center gap-1.5">
      <span className="truncate max-w-[130px]" title={value} style={{ color: '#64748B' }}>{value}</span>
      <a
        href={mapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="Ver en Google Maps"
        className="flex-shrink-0 rounded p-0.5 transition-colors hover:bg-blue-50"
        style={{ color: '#3B82F6' }}
        onClick={(e) => e.stopPropagation()}
      >
        <MapPin size={14} />
      </a>
    </span>
  );
}

type ViewMode = 'resumen' | 'eventos';
type PeriodFilter = 'hoy' | 'semana' | 'mes' | 'personalizado';

const getGeolocation = (): Promise<{ lat: number; lon: number; text: string } | null> =>
  new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    const timer = setTimeout(() => resolve(null), 15000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          text: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
        });
      },
      () => { clearTimeout(timer); resolve(null); },
      { timeout: 15000, maximumAge: 30000, enableHighAccuracy: true }
    );
  });

interface FichajesModuleProps {
  // When defined, overrides the internal centro filter (used by the Coordinador
  // panel, which provides its own multi-center switcher).
  forcedCentro?: string;
  // Limits the visible centers (and hides the sociedad/centro selects).
  restrictedCentros?: { id: string; nombre: string }[];
}

export default function FichajesModule({ forcedCentro, restrictedCentros }: FichajesModuleProps) {
  const { profile } = useAuth();
  const [fichajes, setFichajes] = useState<Fichaje[]>([]);
  const [correcciones, setCorrecciones] = useState<CorreccionAprobada[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterTipo, setFilterTipo] = useState('');
  const [filterDesde, setFilterDesde] = useState('');
  const [filterHasta, setFilterHasta] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('hoy');
  const [filterEmpleado, setFilterEmpleado] = useState('');
  const [workerDropdownOpen, setWorkerDropdownOpen] = useState(false);
  const [filterSociedad, setFilterSociedad] = useState('');
  const [filterCentro, setFilterCentro] = useState('');
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [sociedades, setSociedades] = useState<Sociedad[]>([]);
  const [centros, setCentros] = useState<Centro[]>([]);
  const [deviceNames, setDeviceNames] = useState<Map<string, string>>(new Map());
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<ViewMode>('resumen');
  const [showIncidentOnly, setShowIncidentOnly] = useState(false);
  const [workerYearFichajes, setWorkerYearFichajes] = useState<Fichaje[]>([]);
  const [workerCorrecciones, setWorkerCorrecciones] = useState<CorreccionAprobada[]>([]);

  // Load reference data. `empleados` comes back already scoped by the database
  // policies (RRHH/admin: everyone; supervisors/coordinadores: assigned workers;
  // rrhh_gerontalia: their society).
  useEffect(() => {
    (async () => {
      const [{ data: empData }, { data: socData }, { data: cenData }] = await Promise.all([
        supabase.from('empleados').select('id, user_id, nombre, id_sociedad, centro_trabajo, centro_id, horas_diarias').order('nombre'),
        supabase.from('sociedades').select('id, nombre').order('nombre'),
        supabase.from('centros').select('id, nombre, id_sociedad').order('nombre'),
      ]);
      setEmpleados((empData ?? []) as Empleado[]);
      setSociedades((socData ?? []) as Sociedad[]);
      setCentros((cenData ?? []) as Centro[]);

      // Fetch kiosk + corporate device names for display
      const [{ data: kioskDevs }, { data: corpDevs }] = await Promise.all([
        supabase.from('kiosk_devices').select('device_key, site_name'),
        supabase.from('employee_registered_devices').select('device_key, device_label'),
      ]);
      const map = new Map<string, string>();
      for (const d of (kioskDevs ?? []) as { device_key: string; site_name: string }[]) {
        map.set(d.device_key, d.site_name);
      }
      for (const d of (corpDevs ?? []) as { device_key: string; device_label: string }[]) {
        map.set(d.device_key, d.device_label);
      }
      setDeviceNames(map);
    })();
  }, []);

  // Screen load: only the visible date range is fetched; changing filters re-queries.
  const loadFichajes = useCallback(async () => {
    if (!filterDesde || !filterHasta) return;
    setLoading(true);
    try {
      const [rows, corrRows] = await Promise.all([
        fetchFichajesRango(filterDesde, filterHasta, filterEmpleado),
        fetchCorreccionesAprobadas(filterDesde, filterHasta, filterEmpleado),
      ]);
      setFichajes(rows);
      setCorrecciones(corrRows);
    } finally {
      setLoading(false);
    }
  }, [filterDesde, filterHasta, filterEmpleado]);

  useEffect(() => { loadFichajes(); }, [loadFichajes]);

  // Apply period filter to date range
  useEffect(() => {
    const today = localDateStr(new Date());
    if (periodFilter === 'hoy') {
      setFilterDesde(today); setFilterHasta(today);
    } else if (periodFilter === 'semana') {
      const { start, end } = getWeekRange(today);
      setFilterDesde(start); setFilterHasta(end);
    } else if (periodFilter === 'mes') {
      const { start, end } = getMonthRange(today);
      setFilterDesde(start); setFilterHasta(end);
    }
  }, [periodFilter]);

  useEffect(() => { setPage(1); }, [search, filterTipo, filterDesde, filterHasta, viewMode, filterEmpleado, filterSociedad, filterCentro, showIncidentOnly]);

  // When a worker is selected, fetch their fichajes + approved corrections for
  // the year, so the week/month/year cards cover those periods without loading
  // every employee's year.
  useEffect(() => {
    if (!filterEmpleado) { setWorkerYearFichajes([]); setWorkerCorrecciones([]); return; }
    const yearStart = `${new Date().getFullYear()}-01-01`;
    const yearEnd = `${new Date().getFullYear()}-12-31`;
    let cancelled = false;
    (async () => {
      const [fichRes, corrRes] = await Promise.all([
        supabase
          .from('fichajes')
          .select('*')
          .eq('empleado_id', filterEmpleado)
          .gte('fecha', yearStart)
          .lte('fecha', yearEnd)
          .order('timestamp', { ascending: true }),
        supabase
          .from('fichajes_correcciones')
          .select('empleado_id,nombre_empleado,fecha,entrada_propuesta,salida_propuesta,clasificacion_ausencia')
          .eq('estado', 'aprobada')
          .eq('empleado_id', filterEmpleado)
          .gte('fecha', yearStart)
          .lte('fecha', yearEnd),
      ]);
      if (cancelled) return;
      setWorkerYearFichajes((fichRes.data ?? []) as Fichaje[]);
      setWorkerCorrecciones((corrRes.data ?? []) as unknown as CorreccionAprobada[]);
    })();
    return () => { cancelled = true; };
  }, [filterEmpleado]);

  // Build lookup by empleado_id (robust against name variations like with/without comma)
  const empleadoById = useMemo(() => {
    const map = new Map<string, Empleado>();
    for (const e of empleados) map.set(e.id, e);
    return map;
  }, [empleados]);

  // Helper: expected daily minutes for a given employee ID
  const expectedMinutesFor = (empId: string | null): number => {
    if (!empId) return 8 * 60;
    const emp = empleadoById.get(empId);
    const horas = emp?.horas_diarias;
    return horas != null && !isNaN(horas) && horas > 0 ? Math.round(horas * 60) : 8 * 60;
  };

  const applyDateRange = (f: Fichaje) => {
    if (filterDesde && f.fecha < filterDesde) return false;
    if (filterHasta && f.fecha > filterHasta) return false;
    return true;
  };

  const effectiveCentro = forcedCentro !== undefined ? forcedCentro : filterCentro;
  const centrosDisplay = restrictedCentros ?? centros;

  // Sociedad/centro matching: by centro_id when present, falling back to name
  const matchesSociedadCentro = (emp: Empleado | undefined) => {
    if (filterSociedad || effectiveCentro) {
      if (!emp) return false;
      if (filterSociedad && emp.id_sociedad !== filterSociedad) return false;
      if (effectiveCentro) {
        const centro = centrosDisplay.find((c) => c.id === effectiveCentro);
        if (centro && (emp.centro_id ? emp.centro_id !== centro.id : emp.centro_trabajo !== centro.nombre)) return false;
      }
    }
    return true;
  };

  const matchesTextFilters = (f: Fichaje) => {
    if (search && !f.nombre_empleado.toLowerCase().includes(search.toLowerCase())) return false;
    return matchesSociedadCentro(f.empleado_id ? empleadoById.get(f.empleado_id) : undefined);
  };

  // Approved corrections prevail over original timestamps everywhere
  const displayFichajes = useMemo(
    () => mergeCorreccionesIntoFichajes(fichajes, correcciones),
    [fichajes, correcciones],
  );

  const filteredFichajes = useMemo(() => displayFichajes.filter((f) => {
    if (filterTipo && f.tipo_evento !== filterTipo) return false;
    if (!applyDateRange(f)) return false;
    return matchesTextFilters(f);
  }), [displayFichajes, filterTipo, filterDesde, filterHasta, search, filterSociedad, effectiveCentro, empleadoById]);

  const resumenesBase = useMemo(() => displayFichajes.filter((f) => {
    if (!applyDateRange(f)) return false;
    return matchesTextFilters(f);
  }), [displayFichajes, filterDesde, filterHasta, search, filterSociedad, effectiveCentro, empleadoById]);

  const allResumenes = useMemo(() => buildResumenes(resumenesBase), [resumenesBase]);

  const resumenes = useMemo(() => (showIncidentOnly
    ? allResumenes.filter((r) => isIncident(r.duracion_neta, expectedMinutesFor(r.empleado_id)))
    : allResumenes
  ), [allResumenes, showIncidentOnly, empleadoById]);

  // Tabla "Resumen diario": una fila por empleado y día con las horas sumadas
  const resumenesPorDia = useMemo(() => {
    const agrupados = agruparPorDia(allResumenes);
    return showIncidentOnly
      ? agrupados.filter((r) => isIncident(r.duracion_neta, expectedMinutesFor(r.empleado_id)))
      : agrupados;
  }, [allResumenes, showIncidentOnly, empleadoById]);

  const tp = viewMode === 'eventos'
    ? calcTotalPages(filteredFichajes.length, 25)
    : calcTotalPages(resumenesPorDia.length, 25);
  const safePage = Math.min(page, tp);
  const pagedEventos = paginate(filteredFichajes, safePage, 25);
  const pagedResumenes = paginate(resumenesPorDia, safePage, 25);

  const totalDuracion = resumenes.reduce((acc, r) => acc + (r.duracion_neta ?? 0), 0);
  const incidentCount = resumenes.filter((r) => isIncident(r.duracion_neta, expectedMinutesFor(r.empleado_id))).length;
  const today = localDateStr(new Date());

  const weekRange = getWeekRange(today);
  const monthRange = getMonthRange(today);
  const yearRange = getYearRange(today);

  // Period totals: worker-specific when selected
  const selectedEmpleadoNombre = filterEmpleado
    ? empleados.find((e) => e.id === filterEmpleado)?.nombre ?? ''
    : '';
  const workerResumenes = useMemo(
    () => (filterEmpleado
      ? buildResumenes(mergeCorreccionesIntoFichajes(workerYearFichajes, workerCorrecciones))
      : []),
    [filterEmpleado, workerYearFichajes, workerCorrecciones],
  );
  const weekMinutes = sumMinutesInRange(workerResumenes, weekRange.start, weekRange.end);
  const monthMinutes = sumMinutesInRange(workerResumenes, monthRange.start, monthRange.end);
  const yearMinutes = sumMinutesInRange(workerResumenes, yearRange.start, yearRange.end);

  const filteredCentros = restrictedCentros
    ? restrictedCentros
    : filterSociedad
      ? centros.filter((c) => c.id_sociedad === filterSociedad)
      : centros;

  const centroNombreDeEmpleado = (empleadoId: string | null): string => {
    if (!empleadoId) return 'Centro no indicado';
    const empleado = empleadoById.get(empleadoId);
    if (!empleado) return 'Centro no indicado';
    if (empleado.centro_id) return centrosDisplay.find((centro) => centro.id === empleado.centro_id)?.nombre ?? empleado.centro_trabajo ?? 'Centro no indicado';
    return empleado.centro_trabajo ?? 'Centro no indicado';
  };

  const reportEmpleados = empleados.filter((empleado) => {
    if (filterEmpleado && empleado.id !== filterEmpleado) return false;
    if (search && !empleado.nombre.toLowerCase().includes(search.toLowerCase())) return false;
    return matchesSociedadCentro(empleado);
  });

  const workerOptions = empleados.filter((empleado) => {
    if (filterSociedad && empleado.id_sociedad !== filterSociedad) return false;
    if (!matchesSociedadCentro(empleado)) return false;
    return empleado.nombre.toLowerCase().includes(search.trim().toLowerCase());
  });

  // Exports query Supabase directly with the active filters, the role scope
  // enforced by RLS, and approved-corrections prevalence.
  const exportarExcel = async () => {
    if (!filterDesde || !filterHasta) return;
    const [rows, corrRows] = await Promise.all([
      fetchFichajesRango(filterDesde, filterHasta, filterEmpleado),
      fetchCorreccionesAprobadas(filterDesde, filterHasta, filterEmpleado),
    ]);
    const resumenesExport = buildResumenes(mergeCorreccionesIntoFichajes(rows, corrRows)).filter((r) => {
      if (search && !r.nombre.toLowerCase().includes(search.toLowerCase())) return false;
      return matchesSociedadCentro(r.empleado_id ? empleadoById.get(r.empleado_id) : undefined);
    });
    let totalsRes: JornadaResumen[] = workerResumenes;
    if (!filterEmpleado) {
      const yearStart = `${new Date().getFullYear()}-01-01`;
      const yearEnd = `${new Date().getFullYear()}-12-31`;
      const empIds = empleados.map((e) => e.id);
      const [yearRows, yearCorr] = await Promise.all([
        fetchFichajesRango(yearStart, yearEnd, '', empIds),
        fetchCorreccionesAprobadas(yearStart, yearEnd, '', empIds),
      ]);
      totalsRes = buildResumenes(mergeCorreccionesIntoFichajes(yearRows, yearCorr));
    }
    exportExcel(resumenesExport, expectedMinutesFor, totalsRes, selectedEmpleadoNombre);
  };

  const exportarIncidencias = async () => {
    if (!filterDesde || !filterHasta) return;
    const [rows, corrRows] = await Promise.all([
      fetchFichajesRango(filterDesde, filterHasta, filterEmpleado),
      fetchCorreccionesAprobadas(filterDesde, filterHasta, filterEmpleado),
    ]);
    const resumenesExport = buildResumenes(mergeCorreccionesIntoFichajes(rows, corrRows)).filter((r) => {
      if (search && !r.nombre.toLowerCase().includes(search.toLowerCase())) return false;
      return matchesSociedadCentro(r.empleado_id ? empleadoById.get(r.empleado_id) : undefined);
    });
    exportIncidentPDF(resumenesExport, filterDesde, filterHasta, expectedMinutesFor, selectedEmpleadoNombre);
  };

  const exportarHoras = async () => {
    const yearStart = `${new Date().getFullYear()}-01-01`;
    const yearEnd = `${new Date().getFullYear()}-12-31`;
    const empIds = reportEmpleados.map((e) => e.id);
    const [rows, corrRows] = await Promise.all([
      fetchFichajesRango(yearStart, yearEnd, '', empIds),
      fetchCorreccionesAprobadas(yearStart, yearEnd, '', empIds),
    ]);
    await exportHoursPDF(reportEmpleados, rows, corrRows);
  };

  const deviceLabel = (key: string | null): string => {
    if (!key) return '—';
    return deviceNames.get(key) ?? key;
  };

  return (
    <div className="space-y-4">
      {/* Clock panel for the current user */}
      {profile && (
        <ClockPanel profile={{ id: profile.id, nombre: profile.nombre }} onChanged={() => { loadFichajes(); }} />
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total eventos', value: filterEmpleado ? filteredFichajes.length : '—', color: '#0369A1', bg: '#EFF6FF' },
          { label: 'Hoy', value: filterEmpleado ? filteredFichajes.filter((f) => f.fecha === today).length : '—', color: '#16A34A', bg: '#F0FDF4' },
          { label: 'Jornadas completas', value: filterEmpleado ? resumenes.filter((r) => r.entrada && r.salida).length : '—', color: '#7C3AED', bg: '#F5F3FF' },
          { label: 'Incidencias', value: filterEmpleado ? incidentCount : '—', color: '#DC2626', bg: '#FEF2F2' },
        ].map((kpi, i) => (
          <div key={i} className="rounded-xl p-4" style={{ backgroundColor: kpi.bg }}>
            <p className="text-2xl font-bold" style={{ color: kpi.color }}>{kpi.value}</p>
            <p className="text-xs font-medium mt-0.5" style={{ color: kpi.color + 'AA' }}>{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* Period hour totals — worker-specific */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'Horas esta semana (Lun–Dom)', value: filterEmpleado ? formatDuration(weekMinutes) : '—', color: '#0369A1', bg: '#EFF6FF', sub: `${weekRange.start} → ${weekRange.end}` },
          { label: 'Horas este mes', value: filterEmpleado ? formatDuration(monthMinutes) : '—', color: '#16A34A', bg: '#F0FDF4', sub: `${monthRange.start} → ${monthRange.end}` },
          { label: 'Horas este año', value: filterEmpleado ? formatDuration(yearMinutes) : '—', color: '#D97706', bg: '#FFFBEB', sub: `${yearRange.start} → ${yearRange.end}` },
        ].map((kpi, i) => (
          <div key={i} className="rounded-xl p-4" style={{ backgroundColor: kpi.bg }}>
            <p className="text-2xl font-bold" style={{ color: kpi.color }}>{kpi.value}</p>
            <p className="text-xs font-medium mt-0.5" style={{ color: kpi.color + 'AA' }}>{kpi.label}</p>
            <p className="text-[10px] mt-1" style={{ color: kpi.color + '88' }}>
              {filterEmpleado ? `${selectedEmpleadoNombre} · ${kpi.sub}` : `Selecciona un trabajador · ${kpi.sub}`}
            </p>
          </div>
        ))}
      </div>

      {/* Table card */}
      <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>

        {/* Controls */}
        <div className="px-5 py-4 flex flex-wrap items-center gap-3" style={{ borderBottom: '1px solid #F1F5F9' }}>
          {/* Search */}
          <div className="flex items-center gap-2 flex-1 min-w-[160px] px-3 py-1.5 rounded-lg" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <Search size={13} style={{ color: '#94A3B8' }} />
            <input
              type="text" value={search}
              onChange={(e) => { setSearch(e.target.value); if (filterEmpleado) setFilterEmpleado(''); }}
              placeholder="Buscar trabajador por nombre..."
              className="flex-1 text-sm outline-none bg-transparent" style={{ color: '#1E293B' }}
            />
          </div>

          {/* Period quick presets */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}>
            {(['hoy', 'semana', 'mes', 'personalizado'] as PeriodFilter[]).map((p) => (
              <button key={p} onClick={() => setPeriodFilter(p)}
                className="px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
                style={{ backgroundColor: periodFilter === p ? '#0F172A' : '#F8FAFC', color: periodFilter === p ? '#FFFFFF' : '#475569' }}>
                {p === 'hoy' ? 'Hoy' : p === 'semana' ? 'Semana' : p === 'mes' ? 'Mes' : 'Personalizado'}
              </button>
            ))}
          </div>

          {/* Date range selector — always visible */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <Calendar size={14} style={{ color: '#94A3B8' }} />
            <input
              type="date"
              value={filterDesde}
              onChange={(e) => { setFilterDesde(e.target.value); setPeriodFilter('personalizado'); }}
              className="text-sm outline-none cursor-pointer bg-transparent"
              style={{ color: '#475569' }}
              aria-label="Fecha desde"
            />
            <span className="text-xs font-medium" style={{ color: '#94A3B8' }}>→</span>
            <input
              type="date"
              value={filterHasta}
              onChange={(e) => { setFilterHasta(e.target.value); setPeriodFilter('personalizado'); }}
              className="text-sm outline-none cursor-pointer bg-transparent"
              style={{ color: '#475569' }}
              aria-label="Fecha hasta"
            />
          </div>

          {/* Worker filter */}
          <div className="relative w-full sm:w-[240px]" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setWorkerDropdownOpen(false);
          }}>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
              <Search size={13} style={{ color: '#94A3B8' }} />
              <input
                type="text"
                value={search}
                onFocus={() => setWorkerDropdownOpen(true)}
                onClick={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  setSearch(event.target.value);
                  if (filterEmpleado) setFilterEmpleado('');
                  setWorkerDropdownOpen(true);
                }}
                placeholder="Buscar trabajador..."
                className="min-w-0 flex-1 text-sm outline-none bg-transparent"
                style={{ color: '#1E293B' }}
                aria-label="Buscar trabajador para filtrar"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => { setSearch(''); setFilterEmpleado(''); setWorkerDropdownOpen(false); }}
                  className="text-xs cursor-pointer"
                  style={{ color: '#94A3B8' }}
                  aria-label="Limpiar trabajador"
                >
                  Limpiar
                </button>
              )}
            </div>
            {workerDropdownOpen && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg p-1 shadow-lg" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <button
                  type="button"
                  onClick={() => { setFilterEmpleado(''); setSearch(''); setWorkerDropdownOpen(false); }}
                  className="w-full rounded-md px-3 py-2 text-left text-sm cursor-pointer hover:bg-slate-50"
                  style={{ color: '#475569' }}
                >
                  Todos los trabajadores
                </button>
                {workerOptions.map((empleado) => (
                  <button
                    type="button"
                    key={empleado.id}
                    onClick={() => { setFilterEmpleado(empleado.id); setSearch(empleado.nombre); setWorkerDropdownOpen(false); }}
                    className="w-full rounded-md px-3 py-2 text-left text-sm cursor-pointer hover:bg-slate-50"
                    style={{ color: '#1E293B', backgroundColor: filterEmpleado === empleado.id ? '#EFF6FF' : undefined }}
                  >
                    {empleado.nombre}
                  </button>
                ))}
                {workerOptions.length === 0 && (
                  <p className="px-3 py-2 text-sm" style={{ color: '#94A3B8' }}>No se encontraron trabajadores</p>
                )}
              </div>
            )}
          </div>

          {/* Empresa filter */}
          {!restrictedCentros && (
          <select value={filterSociedad} onChange={(e) => { setFilterSociedad(e.target.value); setFilterCentro(''); }}
            className="px-3 py-1.5 rounded-lg text-sm outline-none cursor-pointer"
            style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', color: '#475569' }}>
            <option value="">Todas las empresas</option>
            {sociedades.map((s) => (
              <option key={s.id} value={s.id}>{s.nombre}</option>
            ))}
          </select>
          )}

          {!restrictedCentros && (
          <select value={filterCentro} onChange={(e) => setFilterCentro(e.target.value)}
            className="px-3 py-1.5 rounded-lg text-sm outline-none cursor-pointer"
            style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', color: '#475569' }}>
            <option value="">Todos los centros</option>
            {filteredCentros.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
          </select>
          )}

          {/* Tipo filter (eventos only) */}
          {viewMode === 'eventos' && (
            <select value={filterTipo} onChange={(e) => setFilterTipo(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-sm outline-none cursor-pointer"
              style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', color: '#475569' }}>
              <option value="">Todos los tipos</option>
              <option value="entrada">Entrada</option>
              <option value="salida">Salida</option>
              <option value="pausa_inicio">Descanso</option>
              <option value="pausa_fin">Fin descanso</option>
              <option value="permiso">Permiso (inicio)</option>
              <option value="permiso_fin">Permiso (fin)</option>
            </select>
          )}

          {/* View toggle */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #E2E8F0' }}>
            {(['resumen', 'eventos'] as ViewMode[]).map((v) => (
              <button key={v} onClick={() => setViewMode(v)}
                className="px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
                style={{ backgroundColor: viewMode === v ? '#0F172A' : '#F8FAFC', color: viewMode === v ? '#FFFFFF' : '#475569' }}>
                {v === 'resumen' ? 'Resumen diario' : 'Todos los eventos'}
              </button>
            ))}
          </div>

          {/* Incident-only toggle */}
          {viewMode === 'resumen' && (
            <button onClick={() => setShowIncidentOnly(!showIncidentOnly)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: showIncidentOnly ? '#FEF2F2' : '#F8FAFC',
                color: showIncidentOnly ? '#DC2626' : '#475569',
                border: `1px solid ${showIncidentOnly ? '#FECACA' : '#E2E8F0'}`,
              }}>
              <AlertTriangle size={12} />
              {showIncidentOnly ? 'Solo incidencias' : 'Filtrar incidencias'}
            </button>
          )}

          {/* Export buttons */}
          <button
            onClick={() => { if (viewMode === 'resumen') exportarExcel(); }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors hover:opacity-80"
            style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }}>
            <Download size={12} />
            Excel
          </button>
          <button
            onClick={exportarIncidencias}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors hover:opacity-80"
            style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}>
            <FileText size={12} />
            Informe Incidencias PDF
          </button>
          <button
            onClick={exportarHoras}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors hover:opacity-80"
            style={{ backgroundColor: '#EFF6FF', color: '#0369A1', border: '1px solid #BFDBFE' }}>
            <FileText size={12} />
            INFORME DE HORAS
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} />
          </div>

        ) : viewMode === 'resumen' ? (
          <>
            {pagedResumenes.length === 0 ? (
              <div className="py-12 text-center">
                <Clock size={28} style={{ color: '#CBD5E1', margin: '0 auto 8px' }} />
                <p className="text-sm" style={{ color: '#94A3B8' }}>No hay jornadas registradas</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" style={{ minWidth: '1000px' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                      {['Empleado', 'Centro', 'Fecha', 'Entrada', 'Salida', 'Pausa', 'Permiso', 'Horas Totales', 'Estado', 'Corr.', 'Dispositivo', 'Ubicación'].map((h) => (
                        <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider" style={{ color: '#94A3B8' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: '#F1F5F9' }}>
                    {pagedResumenes.map((r, i) => {
                      const pausaMin = (r.pausa_inicio && r.pausa_fin)
                        ? Math.round((new Date(r.pausa_fin).getTime() - new Date(r.pausa_inicio).getTime()) / 60000)
                        : null;
                      const inc = incidentType(r.duracion_neta, expectedMinutesFor(r.empleado_id));
                      return (
                        <tr key={i} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-3 font-semibold" style={{ color: '#1E293B' }}>{r.nombre}</td>
                          <td className="px-4 py-3 text-xs font-medium" style={{ color: '#0369A1' }}>{centroNombreDeEmpleado(r.empleado_id)}</td>
                          <td className="px-4 py-3 text-xs" style={{ color: '#475569' }}>{r.fecha}</td>
                          <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: r.entrada ? '#16A34A' : '#CBD5E1' }}>
                            <div className="flex flex-col gap-0.5">
                              <span>{formatTime(r.entrada)}</span>
                              {r.entrada_corregida && (
                                <span className="text-[10px] font-normal" style={{ color: '#94A3B8' }}>
                                  <s>{formatTime(r.entrada_original)}</s>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-mono font-bold" style={{ color: r.salida ? '#DC2626' : '#CBD5E1' }}>
                            <div className="flex flex-col gap-0.5">
                              <span>{formatTime(r.salida)}</span>
                              {r.salida_corregida && (
                                <span className="text-[10px] font-normal" style={{ color: '#94A3B8' }}>
                                  <s>{formatTime(r.salida_original)}</s>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-mono" style={{ color: '#D97706' }}>{formatDuration(pausaMin)}</td>
                          <td className="px-4 py-3">
                            {r.permiso ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#F5F3FF', color: '#7C3AED', border: '1px solid #DDD6FE' }}>
                                  {formatTime(r.permiso)}
                                </span>
                                {r.permiso_fin && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#EDE9FE', color: '#6D28D9', border: '1px solid #C4B5FD' }}>
                                    → {formatTime(r.permiso_fin)}
                                  </span>
                                )}
                                {r.duracion_permiso != null && (
                                  <span className="text-[10px]" style={{ color: '#7C3AED' }}>{formatDuration(r.duracion_permiso)}</span>
                                )}
                              </div>
                            ) : <span style={{ color: '#CBD5E1' }}>—</span>}
                          </td>
                          <td className="px-4 py-3 text-sm font-bold" style={{ color: r.duracion_neta !== null ? (inc ? '#DC2626' : '#0369A1') : '#CBD5E1' }}>
                            <div className="flex items-center gap-1.5">
                              {formatDuration(r.duracion_neta)}
                              {r.es_nocturno && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: '#1E1B4B', color: '#A5B4FC', border: '1px solid #312E81' }} title="Turno nocturno: la salida se registró al día siguiente">
                                  Nocturno
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {inc === 'excess' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}>
                                <ChevronUp size={10} /> Exceso
                              </span>
                            )}
                            {inc === 'deficit' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#FFFBEB', color: '#D97706', border: '1px solid #FDE68A' }}>
                                <ChevronDown size={10} /> Déficit
                              </span>
                            )}
                            {!inc && r.duracion_neta !== null && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                                Normal
                              </span>
                            )}
                            {r.duracion_neta === null && <span style={{ color: '#CBD5E1' }}>—</span>}
                          </td>
                          <td className="px-4 py-3 text-xs" style={{ color: '#64748B' }}>
                            {(r.entrada_corregida || r.salida_corregida) ? (
                              <span title={r.motivo_correccion ?? ''} className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                                Sí
                              </span>
                            ) : <span style={{ color: '#CBD5E1' }}>—</span>}
                          </td>
                          <td className="px-4 py-3 text-xs max-w-[140px] truncate" style={{ color: '#64748B' }} title={deviceLabel(r.dispositivo)}>{deviceLabel(r.dispositivo)}</td>
                          <td className="px-4 py-3 text-xs" style={{ color: '#64748B' }}><UbicacionCell value={r.ubicacion} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={safePage} totalPages={tp} totalItems={resumenesPorDia.length} pageSize={25} onPage={setPage} />
          </>

        ) : (
          <>
            {pagedEventos.length === 0 ? (
              <div className="py-12 text-center">
                <Clock size={28} style={{ color: '#CBD5E1', margin: '0 auto 8px' }} />
                <p className="text-sm" style={{ color: '#94A3B8' }}>No hay eventos</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" style={{ minWidth: '900px' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                      {['Empleado', 'Centro', 'Fecha / Hora', 'Tipo', 'Dispositivo', 'Ubicación', 'Notas'].map((h) => (
                        <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider" style={{ color: '#94A3B8' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: '#F1F5F9' }}>
                    {pagedEventos.map((f) => {
                      const tipo = TIPO_LABELS[f.tipo_evento] ?? { label: f.tipo_evento, color: '#475569', bg: '#F8FAFC', border: '#E2E8F0' };
                      return (
                        <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-3 font-semibold" style={{ color: '#1E293B' }}>
                            {f.nombre_empleado}
                            {f.es_manual && <span className="ml-2 text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: '#FEF9C3', color: '#713F12' }}>Manual</span>}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium" style={{ color: '#0369A1' }}>{centroNombreDeEmpleado(f.empleado_id)}</td>
                          <td className="px-4 py-3">
                            <p className="text-xs font-mono" style={{ color: '#475569' }}>{f.fecha}</p>
                            <p className="text-xs font-mono font-bold" style={{ color: '#1E293B' }}>
                              {formatTime(f.timestamp_corregido ?? f.timestamp)}
                              {f.timestamp_corregido && (
                                <span className="ml-1 inline-flex items-center px-1 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: '#F0FDF4', color: '#16A34A', border: '1px solid #BBF7D0' }} title={`Original: ${formatTime(f.timestamp)}`}>corr.</span>
                              )}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center px-2 py-1 rounded-lg text-xs font-semibold"
                              style={{ backgroundColor: tipo.bg, color: tipo.color, border: `1px solid ${tipo.border}` }}>
                              {tipo.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs max-w-[160px] truncate" style={{ color: '#64748B' }} title={deviceLabel(f.dispositivo)}>{deviceLabel(f.dispositivo)}</td>
                          <td className="px-4 py-3 text-xs" style={{ color: '#64748B' }}><UbicacionCell value={f.ubicacion} /></td>
                          <td className="px-4 py-3 text-xs" style={{ color: '#94A3B8' }}>{f.nota_correccion ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={safePage} totalPages={tp} totalItems={filteredFichajes.length} pageSize={25} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
