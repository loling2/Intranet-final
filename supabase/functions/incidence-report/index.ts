import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// ─── Types & helpers ──────────────────────────────────────────────────────────

interface Incidencia {
  nombre: string;
  entrada: string | null;
  salida: string | null;
  duracionMin: number;
  tipo: "exceso" | "deficit" | "sin_salida" | "no_fichado";
  salidaAuto: boolean;
}

function fmtDate(d: string): string {
  const [y, m, day] = d.split("-");
  const months = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  return `${parseInt(day)} de ${months[parseInt(m)-1]} de ${y}`;
}
function fmtDateShort(d: string): string { const [y,m,day]=d.split("-"); return `${day}/${m}/${y}`; }
function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Atlantic/Canary" }); }
  catch { return iso ?? "—"; }
}
function fmtDur(min: number): string {
  if (!min) return "—";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}
function dayName(d: string): string {
  const days = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
  return days[new Date(d + "T12:00:00Z").getUTCDay()];
}

function pdfSafe(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, " ");
}

function pdfEscape(value: string): string {
  return pdfSafe(value).replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function wrapBase64(value: string): string {
  return value.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function pdfRgb(hex: string): string {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => (parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(" ");
}

function buildCenterPdf(
  targetDate: string,
  centerName: string,
  supervisorName: string,
  incidencias: Incidencia[],
  correctos: string[],
  totalEmployees: number,
): string {
  const notClocked = incidencias.filter((item) => item.tipo === "no_fichado").length;
  const ficharon = Math.max(0, totalEmployees - notClocked);
  const incidentGroups = ["no_fichado", "sin_salida", "exceso", "deficit"].map((type) => ({
    type,
    items: incidencias.filter((item) => item.tipo === type),
  })).filter((group) => group.items.length > 0);
  const detailLines = incidencias.length
    ? incidentGroups.flatMap((group) => [
        { text: `${typeConfig[group.type].label.toUpperCase()} (${group.items.length})`, color: typeConfig[group.type].text, bold: true, section: true },
        ...group.items.flatMap((item) => [
          { text: item.nombre, color: "#0F172A", bold: true, section: false },
          { text: `Entrada: ${item.tipo === "no_fichado" ? "-" : fmtTime(item.entrada)}    Salida: ${item.salida ? fmtTime(item.salida) : "-"}    Duracion: ${item.duracionMin ? fmtDur(item.duracionMin) : "-"}`, color: "#475569", bold: false, section: false },
        ]),
      ])
    : [{ text: "Sin incidencias", color: "#15803D", bold: true, section: false }];
  const rows = [
    { text: "Detalle de incidencias", color: "#0F172A", bold: true, section: true },
    ...detailLines,
    { text: "Fichajes correctos", color: "#0F172A", bold: true, section: true },
    ...(correctos.length ? correctos.map((name) => ({ text: `- ${name}`, color: "#15803D", bold: false, section: false })) : [{ text: "Ninguno", color: "#64748B", bold: false, section: false }]),
  ];
  const maxChars = 88;
  const wrappedRows = rows.flatMap((row) => {
    if (row.section || row.text.length <= maxChars) return [row];
    const chunks: typeof row[] = [];
    for (let index = 0; index < row.text.length; index += maxChars) chunks.push({ ...row, text: row.text.slice(index, index + maxChars) });
    return chunks;
  });
  const contentHeight = 520;
  const pages: (typeof rows)[] = [];
  let currentPage: typeof rows = [];
  let currentHeight = 0;
  for (const row of wrappedRows) {
    const rowHeight = row.section ? 30 : row.bold ? 17 : 15;
    if (currentPage.length > 0 && currentHeight + rowHeight > contentHeight) {
      pages.push(currentPage);
      currentPage = [];
      currentHeight = 0;
    }
    currentPage.push(row);
    currentHeight += rowHeight;
  }
  if (currentPage.length > 0) pages.push(currentPage);
  if (pages.length === 0) pages.push([]);
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [pageIndex, page] of pages.entries()) {
    const commands = [
      "q", "0.047 0.290 0.431 rg", "0 700 595 142 re", "f", "Q",
      "q", "0.941 0.973 0.996 rg", "36 628 523 52 re", "f", "Q",
      "q", "0.941 0.992 0.957 rg", "36 568 166 44 re", "f", "Q",
      "q", "0.941 0.992 0.957 rg", "214 568 166 44 re", "f", "Q",
      "q", `${incidencias.length ? "1.000 0.969 0.969" : "0.941 0.992 0.957"} rg`, "392 568 167 44 re", "f", "Q",
      `BT /F1 19 Tf 1 1 1 rg 36 790 Td (${pdfEscape("Informe de Fichajes")}) Tj ET`,
      `BT /F1 11 Tf 0.900 0.950 1 rg 36 768 Td (${pdfEscape(centerName)}) Tj ET`,
      `BT /F1 9 Tf 0.800 0.900 0.960 rg 36 748 Td (${pdfEscape(`Responsable: ${supervisorName} · ${dayName(targetDate)}, ${fmtDateShort(targetDate)}`)}) Tj ET`,
      `BT /F1 17 Tf 0.047 0.290 0.431 rg 52 654 Td (${ficharon}) Tj ET`,
      `BT /F1 8 Tf 0.100 0.250 0.350 rg 52 638 Td (Ficharon) Tj ET`,
      `BT /F1 17 Tf 0.047 0.290 0.431 rg 230 654 Td (${correctos.length}) Tj ET`,
      `BT /F1 8 Tf 0.100 0.250 0.350 rg 230 638 Td (Correctos) Tj ET`,
      `BT /F1 17 Tf ${incidencias.length ? "0.863 0.149 0.149" : "0.086 0.510 0.227"} rg 408 654 Td (${incidencias.length}) Tj ET`,
      `BT /F1 8 Tf 0.100 0.250 0.350 rg 408 638 Td (Incidencias) Tj ET`,
    ];
    let y = 594;
    for (const row of page) {
      if (row.section) {
        commands.push(`q 0.945 0.965 0.980 rg 36 ${y - 7} 523 22 re f Q`);
        commands.push(`BT /F1 11 Tf 0.047 0.094 0.165 rg 48 ${y} Td (${pdfEscape(row.text)}) Tj ET`);
        y -= 30;
      } else {
        commands.push(`BT /F1 ${row.bold ? 10 : 9} Tf ${pdfRgb(row.color)} rg 48 ${y} Td (${pdfEscape(row.text)}) Tj ET`);
        y -= row.bold ? 17 : 15;
      }
    }
    commands.push(`BT /F1 8 Tf 0.580 0.647 0.722 rg 36 28 Td (${pdfEscape(`Control de Presencia · Página ${pageIndex + 1} de ${pages.length}`)}) Tj ET`);
    const stream = commands.join("\n");
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents " + `${objects.length} 0 R >>`);
  }
  const serializedObjects = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`);
  const body = serializedObjects.join("");
  const offsets: number[] = [];
  let position = "%PDF-1.4\n".length;
  for (const serialized of serializedObjects) { offsets.push(position); position += serialized.length; }
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `).join("\n")}\n`;
  return bytesToBase64(new TextEncoder().encode(`%PDF-1.4\n${body}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF`));
}
function nextDate(d: string): string {
  const date = new Date(`${d}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

const typeConfig: Record<string, { label: string; bg: string; text: string; border: string; dot: string }> = {
  sin_salida: { label: "Sin salida", bg: "#F5F3FF", text: "#7C3AED", border: "#DDD6FE", dot: "#7C3AED" },
  exceso:     { label: "Exceso de horas",  bg: "#FEF2F2", text: "#DC2626", border: "#FECACA", dot: "#DC2626" },
  deficit:    { label: "Déficit de horas", bg: "#FFFBEB", text: "#D97706", border: "#FDE68A", dot: "#F59E0B" },
  no_fichado: { label: "No ha fichado", bg: "#FFF7ED", text: "#C2410C", border: "#FED7AA", dot: "#EA580C" },
};

function buildReportHtml(
  targetDate: string,
  incidencias: Incidencia[],
  correctos: string[],
  totalFicharon: number,
  isSupervisor: boolean,
  supervisorName: string | null,
): string {
  const totalIncidencias = incidencias.length;
  const totalCorrectos = correctos.length;
  const hasFichajes = totalFicharon > 0;
  const subtitle = isSupervisor && supervisorName ? `Responsable: ${supervisorName}` : "";

  // Stats bar
  const statsBar = `
<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 24px;">
  <tr>
    <td width="33%" style="padding:0 6px 0 0;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#F0FDF4;border-radius:12px;border:1px solid #BBF7D0;">
        <tr><td style="padding:16px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:#16A34A;line-height:1;">${totalFicharon}</div>
          <div style="font-size:11px;color:#166534;margin-top:4px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Ficharon</div>
        </td></tr>
      </table>
    </td>
    <td width="33%" style="padding:0 3px;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#F0FDF4;border-radius:12px;border:1px solid #BBF7D0;">
        <tr><td style="padding:16px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:#16A34A;line-height:1;">${totalCorrectos}</div>
          <div style="font-size:11px;color:#166534;margin-top:4px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Correctos</div>
        </td></tr>
      </table>
    </td>
    <td width="33%" style="padding:0 0 0 6px;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:${totalIncidencias > 0 ? "#FEF2F2" : "#F0FDF4"};border-radius:12px;border:1px solid ${totalIncidencias > 0 ? "#FECACA" : "#BBF7D0"};">
        <tr><td style="padding:16px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:${totalIncidencias > 0 ? "#DC2626" : "#16A34A"};line-height:1;">${totalIncidencias}</div>
          <div style="font-size:11px;color:${totalIncidencias > 0 ? "#991B1B" : "#166534"};margin-top:4px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Incidencias</div>
        </td></tr>
      </table>
    </td>
  </tr>
</table>`;

  let incidenciasBlock = "";
  if (incidencias.length > 0) {
    const groups: { type: string; items: Incidencia[] }[] = [
      { type: "no_fichado", items: incidencias.filter(i => i.tipo === "no_fichado") },
      { type: "sin_salida", items: incidencias.filter(i => i.tipo === "sin_salida") },
      { type: "exceso",     items: incidencias.filter(i => i.tipo === "exceso") },
      { type: "deficit",    items: incidencias.filter(i => i.tipo === "deficit") },
    ].filter(g => g.items.length > 0);

    incidenciasBlock = groups.map(group => {
      const cfg = typeConfig[group.type];
      const rows = group.items.map((inc, idx) => {
        const salidaDisplay = (inc.tipo === "sin_salida" && !inc.salidaAuto) || inc.tipo === "no_fichado" ? "—" : fmtTime(inc.salida);
        const durDisplay = (inc.tipo === "sin_salida" && !inc.salidaAuto) || inc.tipo === "no_fichado" ? "—" : fmtDur(inc.duracionMin);
        const entradaDisplay = inc.tipo === "no_fichado" ? "—" : fmtTime(inc.entrada);
        const rowBg = idx % 2 === 0 ? "#FFFFFF" : "#FAFAFA";
        const autoTag = inc.salidaAuto
          ? `<span style="display:inline-block;font-size:9px;background:#F5F3FF;color:#7C3AED;border:1px solid #DDD6FE;border-radius:4px;padding:1px 5px;margin-left:4px;font-weight:600;vertical-align:middle;">AUTO</span>`
          : "";
        return `
<tr style="background:${rowBg};">
  <td style="padding:10px 12px;border-bottom:1px solid #F1F5F9;">
    <div style="font-size:13px;font-weight:600;color:#0F172A;">${inc.nombre}${autoTag}</div>
  </td>
  <td style="padding:10px 12px;border-bottom:1px solid #F1F5F9;text-align:center;">
    <span style="display:inline-block;background:${inc.tipo === "no_fichado" ? "#F8FAFC" : "#F0FDF4"};color:${inc.tipo === "no_fichado" ? "#94A3B8" : "#16A34A"};border-radius:6px;padding:3px 8px;font-size:12px;font-weight:700;">${entradaDisplay}</span>
  </td>
  <td style="padding:10px 12px;border-bottom:1px solid #F1F5F9;text-align:center;">
    <span style="display:inline-block;background:${inc.tipo==="sin_salida" && !inc.salidaAuto ? "#F8FAFC" : "#FEF2F2"};color:${inc.tipo==="sin_salida" && !inc.salidaAuto ? "#94A3B8" : "#DC2626"};border-radius:6px;padding:3px 8px;font-size:12px;font-weight:700;">${salidaDisplay}</span>
  </td>
  <td style="padding:10px 12px;border-bottom:1px solid #F1F5F9;text-align:center;">
    <span style="display:inline-block;background:${cfg.bg};color:${cfg.text};border-radius:6px;padding:3px 8px;font-size:12px;font-weight:700;">${durDisplay}</span>
  </td>
</tr>`;
      }).join("");

      return `
<div style="margin-bottom:20px;">
  <div style="display:flex;align-items:center;margin-bottom:8px;">
    <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${cfg.dot};margin-right:8px;flex-shrink:0;"></span>
    <span style="font-size:13px;font-weight:700;color:${cfg.text};text-transform:uppercase;letter-spacing:0.06em;">${cfg.label}</span>
    <span style="margin-left:8px;display:inline-block;font-size:11px;font-weight:700;background:${cfg.bg};color:${cfg.text};border:1px solid ${cfg.border};border-radius:20px;padding:1px 8px;">${group.items.length}</span>
  </div>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid ${cfg.border};">
    <thead>
      <tr style="background:${cfg.bg};">
        <th style="padding:8px 12px;text-align:left;font-size:10px;font-weight:700;color:${cfg.text};text-transform:uppercase;letter-spacing:0.08em;border-bottom:1px solid ${cfg.border};">Empleado</th>
        <th style="padding:8px 12px;text-align:center;font-size:10px;font-weight:700;color:${cfg.text};text-transform:uppercase;letter-spacing:0.08em;border-bottom:1px solid ${cfg.border};">Entrada</th>
        <th style="padding:8px 12px;text-align:center;font-size:10px;font-weight:700;color:${cfg.text};text-transform:uppercase;letter-spacing:0.08em;border-bottom:1px solid ${cfg.border};">Salida</th>
        <th style="padding:8px 12px;text-align:center;font-size:10px;font-weight:700;color:${cfg.text};text-transform:uppercase;letter-spacing:0.08em;border-bottom:1px solid ${cfg.border};">Duración</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
</div>`;
    }).join("");
  }

  let correctosBlock = "";
  if (correctos.length > 0) {
    const items = correctos.map(n =>
      `<span style="display:inline-block;margin:3px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:20px;padding:4px 12px;font-size:12px;color:#166534;font-weight:600;">${n}</span>`
    ).join("");
    correctosBlock = `
<div style="margin-top:24px;padding:16px 20px;background:#F0FDF4;border-radius:12px;border:1px solid #BBF7D0;">
  <div style="font-size:12px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:10px;">✓ Fichajes correctos (${correctos.length})</div>
  <div>${items}</div>
</div>`;
  }

  const notaBlock = incidencias.some(i => i.salidaAuto) ? `
<div style="margin-top:16px;padding:14px 16px;background:#F5F3FF;border-radius:10px;border-left:3px solid #7C3AED;">
  <div style="font-size:11px;font-weight:700;color:#7C3AED;margin-bottom:4px;">ℹ Cierres automáticos</div>
  <div style="font-size:11px;color:#5B21B6;line-height:1.6;">Los fichajes marcados como <strong>AUTO</strong> fueron cerrados por el sistema a las 23:59:59 porque el trabajador no registró la salida. Se recomienda revisar y corregir con la hora real de salida.</div>
</div>` : "";

  if (incidencias.length === 0 && hasFichajes) {
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Informe de Fichajes</title></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;padding:32px 0;"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);max-width:560px;">
  <tr><td style="background:linear-gradient(135deg,#0C4A6E 0%,#0369A1 60%,#0284C7 100%);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:rgba(255,255,255,0.12);border-radius:12px;padding:10px 18px;margin-bottom:14px;">
      <span style="font-size:22px;">📋</span>
    </div>
    <div style="font-size:22px;font-weight:800;color:#FFFFFF;letter-spacing:-0.3px;">Informe de Fichajes</div>
    <div style="font-size:13px;color:rgba(255,255,255,0.75);margin-top:6px;font-weight:500;">${dayName(targetDate)}, ${fmtDate(targetDate)}</div>
    ${subtitle ? `<div style="font-size:12px;color:rgba(255,255,255,0.6);margin-top:4px;">${subtitle}</div>` : ""}
  </td></tr>
  <tr><td style="padding:32px 36px;">
    ${statsBar}
    <div style="text-align:center;padding:32px 0;">
      <div style="display:inline-block;background:#F0FDF4;border-radius:50%;width:64px;height:64px;line-height:64px;font-size:32px;margin-bottom:16px;">✅</div>
      <div style="font-size:18px;font-weight:700;color:#166534;">Sin incidencias</div>
      <div style="font-size:13px;color:#475569;margin-top:8px;">Todos los empleados ficharon correctamente.</div>
    </div>
    ${correctosBlock}
  </td></tr>
  <tr><td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:16px 36px;text-align:center;">
    <div style="font-size:11px;color:#94A3B8;">Generado automáticamente · ${new Date().toLocaleDateString("es-ES", { day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Atlantic/Canary" })}</div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  } else if (!hasFichajes) {
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Informe de Fichajes</title></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;padding:32px 0;"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
  <tr><td style="background:linear-gradient(135deg,#0C4A6E,#0369A1);padding:32px 36px;text-align:center;">
    <div style="font-size:22px;font-weight:800;color:#FFFFFF;">Informe de Fichajes</div>
    <div style="font-size:13px;color:rgba(255,255,255,0.75);margin-top:6px;">${dayName(targetDate)}, ${fmtDate(targetDate)}</div>
    ${subtitle ? `<div style="font-size:12px;color:rgba(255,255,255,0.6);margin-top:4px;">${subtitle}</div>` : ""}
  </td></tr>
  <tr><td style="padding:40px 36px;text-align:center;">
    <div style="font-size:40px;margin-bottom:16px;">📭</div>
    <div style="font-size:16px;font-weight:700;color:#475569;">Sin registros</div>
    <div style="font-size:13px;color:#94A3B8;margin-top:8px;">No hay fichajes registrados para este día.</div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  } else {
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Informe de Fichajes</title></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;padding:32px 0;"><tr><td align="center">
<table width="620" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);max-width:620px;">
  <tr><td style="background:linear-gradient(135deg,#0C4A6E 0%,#0369A1 60%,#0284C7 100%);padding:28px 36px 24px;">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td>
          <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.3px;">📋 Informe de Fichajes</div>
          <div style="font-size:13px;color:rgba(255,255,255,0.8);margin-top:4px;font-weight:500;">${dayName(targetDate)}, ${fmtDate(targetDate)}</div>
          ${subtitle ? `<div style="font-size:12px;color:rgba(255,255,255,0.6);margin-top:2px;">${subtitle}</div>` : ""}
        </td>
        <td align="right">
          <div style="display:inline-block;background:rgba(239,68,68,0.25);border:1px solid rgba(239,68,68,0.5);border-radius:20px;padding:6px 14px;">
            <span style="font-size:13px;font-weight:700;color:#FCA5A5;">${totalIncidencias} incidencia${totalIncidencias !== 1 ? "s" : ""}</span>
          </div>
        </td>
      </tr>
    </table>
  </td></tr>
  <tr><td style="padding:28px 32px;">
    ${statsBar}
    <div style="font-size:14px;font-weight:800;color:#0F172A;margin-bottom:16px;padding-bottom:10px;border-bottom:2px solid #F1F5F9;letter-spacing:-0.2px;">Detalle de incidencias</div>
    ${incidenciasBlock}
    ${notaBlock}
    ${correctosBlock}
  </td></tr>
  <tr><td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:14px 32px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><div style="font-size:11px;color:#94A3B8;">Control de Presencia · Informe automático</div></td>
      <td align="right"><div style="font-size:11px;color:#94A3B8;">${new Date().toLocaleDateString("es-ES", { day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Atlantic/Canary" })}</div></td>
    </tr></table>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Accept date from query param OR from POST body
    const url = new URL(req.url);
    let targetDate = url.searchParams.get("date");
    let testSupervisorId: string | null = null;
    let overrideCuentaId: string | null = null;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (!targetDate) targetDate = body?.date ?? null;
        testSupervisorId = body?.supervisor_id ?? null;
        overrideCuentaId = body?.sender_cuenta_id ?? null;
      } catch { /* no body */ }
    }
    if (!targetDate) {
      // Default: yesterday (the cron sends at 1 AM for the previous day)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      targetDate = yesterday.toISOString().split("T")[0];
    }

    // ── 1. Check enabled & recipient ──────────────────────────────────────────
    const { data: enabledSetting } = await supabase
      .from("ui_settings").select("value").eq("key", "incidence_report_enabled").maybeSingle();
    const enabled = enabledSetting?.value !== "false";

    const { data: emailSetting } = await supabase
      .from("ui_settings").select("value").eq("key", "incidence_report_email").maybeSingle();

    let recipient = emailSetting?.value;
    if (!recipient) {
      const { data: admin } = await supabase
        .from("user_profiles").select("email").eq("role", "admin")
        .order("created_at").limit(1).maybeSingle();
      recipient = admin?.email;
    }
    if (!recipient) return json({ error: "No recipient email configured" }, 400);

    // ── 2. Active SMTP account (or sender-selected) ─────────────────────────
    let cuenta;
    if (overrideCuentaId) {
      const { data: ovCuenta } = await supabase
        .from("email_cuentas").select("*").eq("id", overrideCuentaId).maybeSingle();
      cuenta = ovCuenta;
    }
    if (!cuenta) {
      const { data: senderSetting } = await supabase
        .from("ui_settings").select("value").eq("key", "incidence_report_sender_cuenta_id").maybeSingle();
      if (senderSetting?.value) {
        const { data: selCuenta } = await supabase
          .from("email_cuentas").select("*").eq("id", senderSetting.value).maybeSingle();
        cuenta = selCuenta;
      }
    }
    if (!cuenta) {
      const { data: activeCuenta } = await supabase
        .from("email_cuentas").select("*").eq("activo", true).limit(1).maybeSingle();
      cuenta = activeCuenta;
    }
    if (!cuenta) return json({ error: "No active SMTP account" }, 400);

    // ── 3. Fetch target-day entries and the following day's exits ─────────────
    const followingDate = nextDate(targetDate);
    const { data: fichajes, error: fichErr } = await supabase
      .from("fichajes")
      .select("empleado_id, nombre_empleado, fecha, timestamp, timestamp_corregido, tipo_evento, nota_correccion")
      .in("fecha", [targetDate, followingDate])
      .in("tipo_evento", ["entrada", "salida"])
      .order("timestamp", { ascending: true });

    if (fichErr) throw new Error(fichErr.message);

    // Also fetch total unique employees who worked that day (to show attendance rate)
    const { data: totalEmps } = await supabase
      .from("empleados").select("id, nombre, centro_trabajo").eq("activo", true);
    const totalActive = totalEmps?.length ?? 0;

    // Fetch horas_diarias per employee for per-employee expected hours
    const { data: empHoras } = await supabase
      .from("empleados").select("id, nombre, horas_diarias, centro_trabajo").eq("activo", true);
    const expectedByNombre = new Map<string, number>();
    const expectedById = new Map<string, number>();
    const allActiveEmpleados = new Map<string, { id: string; nombre: string; centro_trabajo: string | null }>();
    for (const e of (empHoras ?? []) as { id: string; nombre: string; horas_diarias: number | null; centro_trabajo: string | null }[]) {
      const mins = e.horas_diarias != null && e.horas_diarias > 0 ? Math.round(e.horas_diarias * 60) : 480;
      expectedByNombre.set(e.nombre.trim().toUpperCase(), mins);
      expectedById.set(e.id, mins);
      allActiveEmpleados.set(e.id, { id: e.id, nombre: e.nombre, centro_trabajo: e.centro_trabajo });
    }
    const TOLERANCE = 10;
    const expectedFor = (empId: string | null, nombre: string): number => {
      if (empId && expectedById.has(empId)) return expectedById.get(empId)!;
      const n = nombre.trim().toUpperCase();
      return expectedByNombre.get(n) ?? 480;
    };

    // ── 4. Compute summaries ──────────────────────────────────────────────────
    const summaries = new Map<string, {
      nombre: string;
      entrada: string | null;
      salida: string | null;
      salidaAuto: boolean;
      salidaReal: string | null;
    }>();

    for (const f of fichajes ?? []) {
      const eff = f.timestamp_corregido ?? f.timestamp;
      const key = f.empleado_id ?? f.nombre_empleado.trim().toLocaleUpperCase("es-ES");
      if (f.tipo_evento === "entrada") {
        if (f.fecha !== targetDate) continue;
        if (!summaries.has(key)) {
          summaries.set(key, { nombre: f.nombre_empleado, entrada: eff, salida: null, salidaAuto: false, salidaReal: null });
        } else {
          const s = summaries.get(key)!;
          if (!s.entrada || eff < s.entrada) s.entrada = eff;
        }
        continue;
      }
      const s = summaries.get(key);
      if (!s || !s.entrada || eff <= s.entrada || s.salida) continue;
      const isAuto = (f.nota_correccion ?? "").includes("Cierre automático");
      s.salida = eff;
      s.salidaAuto = isAuto;
      if (!isAuto) s.salidaReal = eff;
    }

    const incidencias: Incidencia[] = [];
    const correctos: string[] = [];

    for (const [summaryKey, s] of summaries) {
      if (!s.entrada) continue;
      if (s.salidaReal) {
        s.salida = s.salidaReal;
        s.salidaAuto = false;
      }
      if (!s.salida) {
        incidencias.push({ nombre: s.nombre, entrada: s.entrada, salida: "23:59", duracionMin: 0, tipo: "sin_salida", salidaAuto: true });
        continue;
      }
      const durMin = Math.round((new Date(s.salida).getTime() - new Date(s.entrada).getTime()) / 60000);
      const expected = expectedFor(summaryKey, s.nombre);
      if (s.salidaAuto || durMin > expected + TOLERANCE || durMin < expected - TOLERANCE) {
        incidencias.push({
          nombre: s.nombre, entrada: s.entrada, salida: s.salida, duracionMin: durMin,
          tipo: s.salidaAuto ? "sin_salida" : durMin > expected + TOLERANCE ? "exceso" : "deficit",
          salidaAuto: s.salidaAuto,
        });
      } else {
        correctos.push(s.nombre);
      }
    }

    // ── 4b. Detect active employees assigned to a centro who did NOT fichar ────
    // Only flag employees with a centro_trabajo assigned (not null/empty).
    // All days are checked — rest days vary per employee and some work extras.
    {
      const ficharonIds = new Set<string>();
      for (const [, s] of summaries) {
        // Try to match summary entry to an active employee by name
        const upperName = s.nombre.trim().toUpperCase();
        for (const [empId, emp] of allActiveEmpleados) {
          if (emp.nombre.trim().toUpperCase() === upperName) {
            ficharonIds.add(empId);
            break;
          }
        }
      }
      for (const [empId, emp] of allActiveEmpleados) {
        if (!ficharonIds.has(empId) && emp.centro_trabajo && emp.centro_trabajo.trim() !== "") {
          incidencias.push({
            nombre: emp.nombre,
            entrada: null,
            salida: null,
            duracionMin: 0,
            tipo: "no_fichado",
            salidaAuto: false,
          });
        }
      }
    }

    incidencias.sort((a, b) => a.nombre.localeCompare(b.nombre));
    correctos.sort((a, b) => a.localeCompare(b));

    const totalFicharon = summaries.size;
    const totalIncidencias = incidencias.length;
    const totalCorrectos = correctos.length;

    // ── 5. Build premium HTML email ───────────────────────────────────────────
    const subject = `📋 Informe de Fichajes — ${dayName(targetDate)} ${fmtDateShort(targetDate)}`;
    const html = buildReportHtml(targetDate, incidencias, correctos, totalFicharon, false, null);

    if (!enabled && !testSupervisorId) {
      return json({ ok: true, disabled: true, total_incidencias: incidencias.length });
    }

    // ── 6. Send global report via SMTP (skip in supervisor test mode) ─────────
    if (!testSupervisorId && enabled) {
      const smtpResp = await sendSmtp({
        host: cuenta.smtp_host,
        port: cuenta.smtp_port,
        security: cuenta.seguridad,
        user: cuenta.email,
        password: cuenta.password,
        from: cuenta.email,
        to: recipient,
        subject,
        text: `Informe de Fichajes — ${dayName(targetDate)} ${fmtDateShort(targetDate)}. Incidencias: ${totalIncidencias}. Correctos: ${totalCorrectos}.`,
        html,
      });

      if (!smtpResp.ok) {
        return json({ error: smtpResp.error ?? "Error al enviar el correo global" }, 500);
      }
    }

    // ── 7. Send per-supervisor reports ───────────────────────────────────────
    // For each supervisor with assigned employees/centros, build a filtered
    // report with only their employees' fichajes and send it to their email.
    // In test mode, only send to the specified supervisor.
    type ReportRecipient = { id: string; email: string; nombre: string; role?: string; roles?: string[] | null };
    let supervisors: ReportRecipient[] | null;
    if (testSupervisorId) {
      const { data: singleSup } = await supabase
        .from("user_profiles").select("id, email, nombre, role, roles")
        .eq("id", testSupervisorId).maybeSingle();
      supervisors = singleSup ? [singleSup as ReportRecipient] : [];
    } else {
      const staffRoles = ["supervisor", "rrhh", "prevencion", "coordinador", "supervisor_gerontalia", "rrhh_gerontalia", "prevencion_gerontalia", "coordinador_gerontalia"];
      const { data } = await supabase
        .from("user_profiles").select("id, email, nombre, role, roles")
        .or(`role.in.(${staffRoles.join(",")}),roles.ov.{${staffRoles.join(",")}}`)
        .eq("activo", true);
      supervisors = (data ?? []) as ReportRecipient[];
    }

    const supervisorResults: { email: string; ok: boolean; error?: string }[] = [];

    let supIndex = 0;
    for (const sup of supervisors ?? []) {
      try {
        supIndex++;

        // Check for custom recipient and sender overrides for this supervisor
        const { data: supSettings } = await supabase
          .from("ui_settings").select("key, value")
          .in("key", [`incidence_report_sup_email_${sup.id}`, `incidence_report_sup_sender_cuenta_${sup.id}`]);
        const supSettingsMap = new Map((supSettings ?? []).map((setting) => [setting.key, setting.value]));
        const supRecipient = supSettingsMap.get(`incidence_report_sup_email_${sup.id}`)?.trim() || sup.email;
        if (!supRecipient) continue; // skip supervisors with no email
        const supSenderCuentaId = supSettingsMap.get(`incidence_report_sup_sender_cuenta_${sup.id}`);
        let supCuenta = cuenta;
        if (supSenderCuentaId) {
          const { data: selectedCuenta } = await supabase
            .from("email_cuentas").select("*").eq("id", supSenderCuentaId).eq("activo", true).maybeSingle();
          if (selectedCuenta) supCuenta = selectedCuenta;
        }

        // Get employees from the recipient's direct scope and, for coordinators, their assigned supervisors.
        const scopedSupervisorIds = new Set<string>([sup.id]);
        const recipientRoles = new Set([sup.role, ...(sup.roles ?? [])]);
        if (recipientRoles.has("coordinador") || recipientRoles.has("coordinador_gerontalia")) {
          const { data: assignedSupervisors } = await supabase
            .from("coordinador_supervisores").select("supervisor_id").eq("coordinador_id", sup.id);
          for (const assignment of (assignedSupervisors ?? []) as { supervisor_id: string }[]) {
            scopedSupervisorIds.add(assignment.supervisor_id);
          }
        }
        const supEmpIds = new Set<string>();
        for (const scopedSupervisorId of scopedSupervisorIds) {
          const { data: supEmpData } = await supabase
            .rpc("get_supervisor_empleados", { p_supervisor_id: scopedSupervisorId });
          for (const row of (supEmpData ?? []) as { empleado_id: string }[]) supEmpIds.add(row.empleado_id);
        }
        const supEmployeeIds = [...supEmpIds];

        if (supEmployeeIds.length === 0) continue; // skip responsible users with no employees

        // Fetch fichajes for this supervisor's employees only
        const { data: supFichajes, error: supFichErr } = await supabase
          .from("fichajes")
          .select("empleado_id, nombre_empleado, fecha, timestamp, timestamp_corregido, tipo_evento, nota_correccion")
          .in("fecha", [targetDate, followingDate])
          .in("tipo_evento", ["entrada", "salida"])
          .in("empleado_id", supEmployeeIds)
          .order("timestamp", { ascending: true });

        if (supFichErr) throw new Error(supFichErr.message);

        // Build filtered summaries for this supervisor
        const supSummaries = new Map<string, {
          nombre: string; entrada: string | null; salida: string | null;
          salidaAuto: boolean; salidaReal: string | null;
        }>();

        for (const f of supFichajes ?? []) {
          const eff = f.timestamp_corregido ?? f.timestamp;
          const key = f.empleado_id ?? f.nombre_empleado.trim().toLocaleUpperCase("es-ES");
          if (f.tipo_evento === "entrada") {
            if (f.fecha !== targetDate) continue;
            if (!supSummaries.has(key)) {
              supSummaries.set(key, { nombre: f.nombre_empleado, entrada: eff, salida: null, salidaAuto: false, salidaReal: null });
            } else {
              const s = supSummaries.get(key)!;
              if (!s.entrada || eff < s.entrada) s.entrada = eff;
            }
            continue;
          }
          const s = supSummaries.get(key);
          if (!s || !s.entrada || eff <= s.entrada || s.salida) continue;
          const isAuto = (f.nota_correccion ?? "").includes("Cierre automático");
          s.salida = eff;
          s.salidaAuto = isAuto;
          if (!isAuto) s.salidaReal = eff;
        }

        const supIncidencias: Incidencia[] = [];
        const supCorrectos: string[] = [];

        // Build set of supervisor's employee IDs that ficharon
        const supFicharonIds = new Set<string>();
        for (const [key, s] of supSummaries) {
          if (s.entrada) {
            // The key is either empleado_id or uppercased nombre
            if (typeof key === "string" && allActiveEmpleados.has(key)) {
              supFicharonIds.add(key);
            } else {
              const upperName = s.nombre.trim().toUpperCase();
              for (const [empId, emp] of allActiveEmpleados) {
                if (emp.nombre.trim().toUpperCase() === upperName && supEmpIds.has(empId)) {
                  supFicharonIds.add(empId);
                  break;
                }
              }
            }
          }
        }

        // Detect supervisor's employees who did NOT fichar
        {
          for (const empId of supEmployeeIds) {
            if (!supFicharonIds.has(empId)) {
              const emp = allActiveEmpleados.get(empId);
              if (emp && emp.centro_trabajo && emp.centro_trabajo.trim() !== "") {
                supIncidencias.push({
                  nombre: emp.nombre,
                  entrada: null,
                  salida: null,
                  duracionMin: 0,
                  tipo: "no_fichado",
                  salidaAuto: false,
                });
              }
            }
          }
        }

        for (const [supKey, s] of supSummaries) {
          if (!s.entrada) continue;
          if (s.salidaReal) { s.salida = s.salidaReal; s.salidaAuto = false; }
          if (!s.salida) {
            supIncidencias.push({ nombre: s.nombre, entrada: s.entrada, salida: "23:59", duracionMin: 0, tipo: "sin_salida", salidaAuto: true });
            continue;
          }
          const durMin = Math.round((new Date(s.salida).getTime() - new Date(s.entrada).getTime()) / 60000);
          const expected = expectedFor(supKey, s.nombre);
          if (s.salidaAuto || durMin > expected + TOLERANCE || durMin < expected - TOLERANCE) {
            supIncidencias.push({
              nombre: s.nombre, entrada: s.entrada, salida: s.salida, duracionMin: durMin,
              tipo: s.salidaAuto ? "sin_salida" : durMin > expected + TOLERANCE ? "exceso" : "deficit",
              salidaAuto: s.salidaAuto,
            });
          } else {
            supCorrectos.push(s.nombre);
          }
        }

        supIncidencias.sort((a, b) => a.nombre.localeCompare(b.nombre));
        supCorrectos.sort((a, b) => a.localeCompare(b));

        const centerNames = new Map<string, Set<string>>();
        for (const employeeId of supEmployeeIds) {
          const employee = allActiveEmpleados.get(employeeId);
          const center = employee?.centro_trabajo?.trim() || "Sin centro asignado";
          if (!centerNames.has(center)) centerNames.set(center, new Set());
          if (employee) centerNames.get(center)!.add(employee.nombre);
        }
        const attachments = [...centerNames.entries()].map(([center, employeeNames]) => {
          const centerIncidencias = supIncidencias.filter((item) => employeeNames.has(item.nombre));
          const centerCorrectos = supCorrectos.filter((name) => employeeNames.has(name));
          return {
            filename: `informe-fichajes-${pdfSafe(center).toLowerCase().replace(/\s+/g, "-")}-${targetDate}.pdf`,
            content: buildCenterPdf(targetDate, center, sup.nombre, centerIncidencias, centerCorrectos, employeeNames.size),
          };
        });

        // Build the supervisor's email (reuse the same HTML structure)
        const supHtml = buildReportHtml(targetDate, supIncidencias, supCorrectos, supSummaries.size, true, sup.nombre);
        const supSubject = `📋 Informe de Fichajes — ${dayName(targetDate)} ${fmtDateShort(targetDate)} (Responsable: ${sup.nombre})`;

        const supResp = await sendSmtp({
          host: supCuenta.smtp_host, port: supCuenta.smtp_port, security: supCuenta.seguridad,
          user: supCuenta.email, password: supCuenta.password, from: supCuenta.email,
          to: supRecipient, subject: supSubject,
          text: `Informe de Fichajes — ${dayName(targetDate)} ${fmtDateShort(targetDate)}. Incidencias: ${supIncidencias.length}. Correctos: ${supCorrectos.length}. Se adjuntan ${attachments.length} PDF(s), uno por centro.`,
          html: supHtml,
          attachments,
        });

        const supDiag: Record<string, unknown> = {
          from: supCuenta.email,
          to: supRecipient,
          num_empleados: supEmployeeIds.length,
          num_fichajes: supFichajes?.length ?? 0,
          num_incidencias: supIncidencias.length,
          num_correctos: supCorrectos.length,
          same_from_to: supCuenta.email.toLowerCase() === supRecipient.toLowerCase(),        };
        supervisorResults.push({ email: supRecipient, ok: supResp.ok, error: supResp.error, diagnostics: supDiag });
      } catch (e) {
        supervisorResults.push({ email: sup.email, ok: false, error: e instanceof Error ? e.message : "Error" });
      }
    }

    return json({ ok: true, total_incidencias: incidencias.length, total_correctos: correctos.length, recipient: testSupervisorId ? supervisorResults[0]?.email ?? recipient : recipient, date: targetDate, supervisor_reports: supervisorResults, test_mode: !!testSupervisorId, sender_email: cuenta.email });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Error interno" }, 500);
  }
});

// ─── Minimal SMTP client ──────────────────────────────────────────────────────

async function sendSmtp(opts: {
  host: string; port: number; security: string;
  user: string; password: string; from: string;
  to: string; subject: string; text: string; html?: string;
  attachments?: { filename: string; content: string }[];
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const useSSL = opts.security === "SSL";
    const useStartTLS = opts.security === "STARTTLS" || opts.security === "TLS";

    let conn: Deno.TcpConn | Deno.TlsConn;
    if (useSSL) {
      conn = await Deno.connectTls({ hostname: opts.host, port: opts.port });
    } else {
      conn = await Deno.connect({ hostname: opts.host, port: opts.port });
    }

    const enc = new TextEncoder();
    const dec = new TextDecoder();

    const writeAll = async (data: Uint8Array) => {
      let offset = 0;
      while (offset < data.length) {
        const written = await conn.write(data.subarray(offset));
        if (!written) throw new Error("SMTP connection closed while sending");
        offset += written;
      }
    };

    const readResponse = async (): Promise<string> => {
      let result = "";
      const buf = new Uint8Array(4096);
      for (let i = 0; i < 10; i++) {
        const n = await conn.read(buf);
        if (!n) break;
        result += dec.decode(buf.subarray(0, n));
        const lines = result.split("\r\n").filter(Boolean);
        const lastLine = lines[lines.length - 1];
        if (lastLine && /^\d{3} /.test(lastLine)) break;
        if (n < buf.length) break;
      }
      return result;
    };

    const cmd = async (line: string): Promise<string> => {
      await writeAll(enc.encode(line + "\r\n"));
      return await readResponse();
    };
    const expect = (response: string, code: string, label: string) => {
      if (!response.startsWith(code)) throw new Error(`${label}: ${response}`);
    };

    const greeting = await readResponse();
    expect(greeting, "220", "SMTP greeting failed");
    expect(await cmd("EHLO localhost"), "250", "EHLO failed");

    if (useStartTLS) {
      const r = await cmd("STARTTLS");
      expect(r, "220", "STARTTLS failed");
      conn = await Deno.startTls(conn as Deno.TcpConn, { hostname: opts.host });
      expect(await cmd("EHLO localhost"), "250", "EHLO after STARTTLS failed");
    }

    expect(await cmd("AUTH LOGIN"), "334", "SMTP auth was not accepted");
    expect(await cmd(btoa(opts.user)), "334", "SMTP username was not accepted");
    const authResp = await cmd(btoa(opts.password));
    expect(authResp, "235", "SMTP password was not accepted");

    expect(await cmd(`MAIL FROM:<${opts.from}>`), "250", "Sender was rejected");
    const recipientResp = await cmd(`RCPT TO:<${opts.to}>`);
    if (!recipientResp.startsWith("250") && !recipientResp.startsWith("251")) throw new Error(`Recipient was rejected: ${recipientResp}`);
    expect(await cmd("DATA"), "354", "SMTP data was not accepted");

    const boundary = crypto.randomUUID().replace(/-/g, "");
    const date = new Date().toUTCString();
    const encodeUtf8Base64 = (value: string) => {
      const bytes = enc.encode(value);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary).match(/.{1,76}/g)!.join("\r\n");
    };
    const encodedSubject = `=?UTF-8?B?${encodeUtf8Base64(opts.subject).replace(/\r\n/g, "")}?=`;
    let message: string;

    if (opts.html || opts.attachments?.length) {
      const alternativeBoundary = crypto.randomUUID().replace(/-/g, "");
      const alternative = [
        `--${alternativeBoundary}`, `Content-Type: text/plain; charset=UTF-8`, `Content-Transfer-Encoding: base64`, ``, encodeUtf8Base64(opts.text), ``,
        ...(opts.html ? [`--${alternativeBoundary}`, `Content-Type: text/html; charset=UTF-8`, `Content-Transfer-Encoding: base64`, ``, encodeUtf8Base64(opts.html), ``] : []),
        `--${alternativeBoundary}--`,
      ].join("\r\n");
      const attachments = (opts.attachments ?? []).flatMap((attachment) => [
        `--${boundary}`, `Content-Type: application/pdf; name="${attachment.filename}"`, `Content-Disposition: attachment; filename="${attachment.filename}"`, `Content-Transfer-Encoding: base64`, ``, wrapBase64(attachment.content), ``,
      ]);
      message = [
        `From: ${opts.from}`, `To: ${opts.to}`, `Subject: ${encodedSubject}`,
        `Date: ${date}`, `MIME-Version: 1.0`,
        `Content-Type: multipart/mixed; boundary="${boundary}"`, ``,
        `--${boundary}`, `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`, ``, alternative,
        ...attachments,
        `--${boundary}--`, ``, `.`,
      ].join("\r\n");
    } else {
      message = [
        `From: ${opts.from}`, `To: ${opts.to}`, `Subject: ${encodedSubject}`,
        `Date: ${date}`, `MIME-Version: 1.0`,
        `Content-Type: text/plain; charset=UTF-8`, `Content-Transfer-Encoding: base64`, ``, encodeUtf8Base64(opts.text), ``, `.`,
      ].join("\r\n");
    }

    const CHUNK = 8192;
    const bytes = enc.encode(message + "\r\n");
    for (let off = 0; off < bytes.length; off += CHUNK) {
      const end = Math.min(off + CHUNK, bytes.length);
      await writeAll(bytes.subarray(off, end));
    }

    const dataResp = await readResponse();
    if (!dataResp.startsWith("250")) throw new Error("Send failed: " + dataResp);

    await cmd("QUIT");
    try { conn.close(); } catch { /* ignore */ }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "SMTP error" };
  }
}
