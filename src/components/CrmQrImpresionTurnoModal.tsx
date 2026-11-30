import { Fragment, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Loader2, Printer, Download, AlertCircle } from 'lucide-react';
import type { Pauta } from './CrmTratamientosModule';

export interface EntradaQr {
  medicacionId: string;
  token: string | null;
  residente: string;
  tratamiento: string;
  medicacion: { nombre: string; dosis: string | null; pauta: Pauta; frecuencia_horas: number | null };
}

interface Props {
  pauta: Pauta;
  labelTurno: string;
  fechaIso: string;
  entradas: EntradaQr[];
  onClose: () => void;
}

const PAUTA_LABEL: Record<Pauta, string> = { manana: 'Turno de Mañana', tarde: 'Turno de Tarde', noche: 'Turno de Noche' };

export default function CrmQrImpresionTurnoModal({ pauta, labelTurno, fechaIso, entradas, onClose }: Props) {
  const [qrUrls, setQrUrls] = useState<Record<string, string>>({});
  const [generando, setGenerando] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const urls: Record<string, string> = {};
      for (const e of entradas.slice(0, 300)) {
        if (!e.token) continue;
        try {
          // margin 4 = zona de silencio estándar; sin ella las cámaras no detectan el QR
          urls[e.medicacionId] = await QRCode.toDataURL(e.token, { width: 512, margin: 4, errorCorrectionLevel: 'M' });
        } catch { /* fila sin QR */ }
      }
      if (!cancelado) { setQrUrls(urls); setGenerando(false); }
    })();
    return () => { cancelado = true; };
  }, [entradas]);

  const imprimir = () => { window.print(); };

  const exportarPdf = async () => {
    setError('');
    try {
      const { default: jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const margin = 14;
      const qrMm = 20;
      const fechaTxt = new Date(fechaIso + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      let y = 0;

      const cabecera = (primera: boolean) => {
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, pageW, 20, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(255, 255, 255);
        doc.text(`Plan de medicación · ${PAUTA_LABEL[pauta]}`, margin, 10);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(203, 213, 225);
        doc.text(`Gerontalia · ${fechaTxt}`, margin, 15.5);
        doc.setFontSize(8.5);
        doc.text(`${entradas.length} medicaciones`, pageW - margin, 10, { align: 'right' });
        doc.text(`${new Date().toLocaleDateString('es-ES')}`, pageW - margin, 15.5, { align: 'right' });
        y = primera ? 28 : 26;
      };

      const pie = () => {
        const total = doc.getNumberOfPages();
        for (let i = 1; i <= total; i++) {
          doc.setPage(i);
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(148, 163, 184);
          doc.text('Escanea cada QR con el lector del acceso rápido (PIN + Leer QR) para registrar la toma.', margin, pageH - 8);
          doc.text(`Página ${i} de ${total}`, pageW - margin, pageH - 8, { align: 'right' });
        }
      };

      cabecera(true);
      let currentResidente = '';
      for (const e of entradas) {
        const altoFila = 20;
        const nuevaSeccion = e.residente !== currentResidente;
        if (y + altoFila + (nuevaSeccion ? 9 : 0) > pageH - 16) { doc.addPage(); cabecera(false); currentResidente = ''; }
        if (e.residente !== currentResidente) {
          const n = entradas.filter((x) => x.residente === e.residente).length;
          doc.setFillColor(241, 245, 249);
          doc.rect(margin, y, pageW - margin * 2, 7.5, 'F');
          doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(15, 23, 42);
          doc.text(e.residente, margin + 2.5, y + 5.2);
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(100, 116, 139);
          doc.text(`${n} medicación${n === 1 ? '' : 'es'}`, pageW - margin - 2.5, y + 5.2, { align: 'right' });
          y += 7.5;
          currentResidente = e.residente;
        }
        const img = e.token ? qrUrls[e.medicacionId] : null;
        if (img) doc.addImage(img, 'PNG', pageW - margin - qrMm - 1, y + 1.5, qrMm, qrMm);
        const anchoTexto = pageW - margin * 2 - qrMm - 8;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(15, 23, 42);
        doc.text(`${e.medicacion.nombre}${e.medicacion.dosis ? ` · ${e.medicacion.dosis}` : ''}`, margin + 2.5, y + 5, { maxWidth: anchoTexto });
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(71, 85, 105);
        doc.text(`${e.tratamiento}${e.medicacion.frecuencia_horas ? ` · cada ${e.medicacion.frecuencia_horas} h` : ''}`, margin + 2.5, y + 9.5, { maxWidth: anchoTexto });
        doc.setFontSize(7.5); doc.setTextColor(100, 116, 139);
        doc.text('Sí: ☐    No: ☐    Hora: ________', margin + 2.5, y + 14.5, { maxWidth: anchoTexto });
        doc.setTextColor(0, 0, 0);
        y += altoFila;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y - 2, pageW - margin, y - 2);
      }
      pie();
      doc.save(`Tratamientos_${PAUTA_LABEL[pauta].replace(/ /g, '_')}_${fechaIso}.pdf`);
    } catch {
      setError('No se pudo generar el PDF. Usa "Imprimir" y elige "Guardar como PDF".');
    }
  };

  let currentResidente = '';
  const fechaTxt = new Date(fechaIso + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 no-print" style={{ backgroundColor: 'rgba(15,23,42,0.48)', backdropFilter: 'blur(3px)' }}>
        <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[88vh]">
          <div className="px-6 py-4 flex items-center justify-between flex-shrink-0" style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}>
            <div>
              <h3 className="text-white font-semibold text-sm">{PAUTA_LABEL[pauta]} — Hoja de medicación</h3>
              <p className="text-white/60 text-xs capitalize">{fechaTxt} · {entradas.length} líneas</p>
            </div>
            <button onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#fff' }}><X size={14} /></button>
          </div>

          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            <p className="text-xs" style={{ color: '#475569' }}>
              Cada línea lleva su código QR. Imprime la hoja y, al pasar lista el turno, escanea cada QR con el lector del acceso rápido para marcar Sí/No.
            </p>
            {generando && (
              <div className="flex items-center justify-center gap-2 py-6">
                <Loader2 size={16} className="animate-spin" style={{ color: '#0369A1' }} />
                <p className="text-sm" style={{ color: '#64748B' }}>Generando códigos QR…</p>
              </div>
            )}
            {error && <p className="flex items-center gap-1.5 text-xs" style={{ color: '#DC2626' }}><AlertCircle size={12} />{error}</p>}
            {!generando && (
              <div className="rounded-xl overflow-y-auto" style={{ border: '1px solid #E2E8F0', maxHeight: '45vh' }}>
                {entradas.map((e) => {
                  const cambia = e.residente !== currentResidente;
                  currentResidente = e.residente;
                  return (
                    <div key={e.medicacionId}>
                      {cambia && (
                        <div className="px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: '#F1F5F9', color: '#0F172A' }}>{e.residente}</div>
                      )}
                      <div className="flex items-center justify-between gap-3 px-3 py-2" style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate" style={{ color: '#1E293B' }}>{e.medicacion.nombre}{e.medicacion.dosis ? ` · ${e.medicacion.dosis}` : ''}</p>
                          <p className="text-[11px] truncate" style={{ color: '#64748B' }}>{e.tratamiento}</p>
                        </div>
                        {qrUrls[e.medicacionId]
                          ? <img src={qrUrls[e.medicacionId]} alt={`QR ${e.medicacion.nombre}`} className="w-12 h-12 shrink-0" />
                          : <span className="text-[10px] shrink-0" style={{ color: '#94A3B8' }}>Sin QR</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="px-6 py-4 flex gap-3 flex-shrink-0" style={{ borderTop: '1px solid #E2E8F0' }}>
            <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Cerrar</button>
            <button onClick={exportarPdf} disabled={generando} className="flex-1 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}><Download size={14} /> PDF</button>
            <button onClick={imprimir} disabled={generando} className="flex-1 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}><Printer size={14} /> Imprimir</button>
          </div>
        </div>
      </div>

      <div className="qr-print-sheet" style={{ display: 'none' }}>
        <div className="qr-sheet-header">
          <div>
            <h1>Plan de medicación · {PAUTA_LABEL[pauta]}</h1>
            <p className="qr-sheet-sub">Gerontalia · <span style={{ textTransform: 'capitalize' }}>{fechaTxt}</span></p>
          </div>
          <div className="qr-sheet-meta">
            <p>{entradas.length} medicaciones</p>
            <p>{new Date().toLocaleDateString('es-ES')}</p>
          </div>
        </div>
        {(() => { currentResidente = ''; return entradas.map((e) => {
          const cambia = e.residente !== currentResidente;
          currentResidente = e.residente;
          return (
            <Fragment key={e.medicacionId}>
              {cambia && (
                <div className="qr-residente">
                  <span>{e.residente}</span>
                  <span className="qr-residente-count">{entradas.filter((x) => x.residente === e.residente).length} medicación{entradas.filter((x) => x.residente === e.residente).length === 1 ? '' : 'es'}</span>
                </div>
              )}
              <div className="qr-fila">
                <div className="qr-fila-info">
                  <p className="qr-med"><strong>{e.medicacion.nombre}</strong>{e.medicacion.dosis ? ` · ${e.medicacion.dosis}` : ''}</p>
                  <p className="qr-trat">{e.tratamiento}{e.medicacion.frecuencia_horas ? ` · cada ${e.medicacion.frecuencia_horas} h` : ''}</p>
                  <p className="qr-checks">Sí: ☐&nbsp;&nbsp;&nbsp;No: ☐&nbsp;&nbsp;&nbsp;&nbsp;Hora: __________&nbsp;&nbsp;&nbsp;&nbsp;Firma: ____________</p>
                </div>
                <div className="qr-celda">
                  {qrUrls[e.medicacionId] && <img src={qrUrls[e.medicacionId]} alt="" />}
                </div>
              </div>
            </Fragment>
          );
        }); })()}
        <p className="qr-sheet-pie">Escanea cada QR con el lector del acceso rápido (PIN + Leer QR) para registrar la toma.</p>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .qr-print-sheet, .qr-print-sheet * { visibility: visible !important; }
          .qr-print-sheet {
            display: block !important;
            position: absolute;
            inset: 0;
            padding: 10mm 12mm;
            background: #fff;
            font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          @page { margin: 8mm; }
        }
        .qr-print-sheet { font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; }
        .qr-print-sheet .qr-sheet-header {
          display: flex; justify-content: space-between; align-items: center;
          background: #0F172A; color: #fff; border-radius: 8px;
          padding: 12px 16px; margin-bottom: 14px;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .qr-print-sheet .qr-sheet-header h1 { font-size: 15pt; margin: 0; font-weight: 700; }
        .qr-print-sheet .qr-sheet-header .qr-sheet-sub { font-size: 9pt; margin: 3px 0 0; color: #CBD5E1; }
        .qr-print-sheet .qr-sheet-header .qr-sheet-meta { text-align: right; font-size: 8.5pt; color: #CBD5E1; }
        .qr-print-sheet .qr-sheet-header .qr-sheet-meta p { margin: 2px 0; }
        .qr-print-sheet .qr-residente {
          display: flex; justify-content: space-between; align-items: center;
          background: #F1F5F9; border-radius: 6px;
          padding: 6px 10px; margin: 10px 0 2px;
          font-weight: 700; font-size: 10.5pt; color: #0F172A;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
          page-break-after: avoid;
        }
        .qr-print-sheet .qr-residente .qr-residente-count { font-weight: 400; font-size: 8pt; color: #64748B; }
        .qr-print-sheet .qr-fila {
          display: flex; justify-content: space-between; align-items: center; gap: 12px;
          padding: 7px 10px; border-bottom: 1px solid #E2E8F0;
          page-break-inside: avoid;
        }
        .qr-print-sheet .qr-fila-info { min-width: 0; }
        .qr-print-sheet .qr-fila .qr-med { margin: 0; font-size: 9.5pt; color: #0F172A; }
        .qr-print-sheet .qr-fila .qr-trat { margin: 2px 0 0; font-size: 8pt; color: #475569; }
        .qr-print-sheet .qr-fila .qr-checks { margin: 5px 0 0; font-size: 8pt; color: #64748B; letter-spacing: 0.02em; }
        .qr-print-sheet .qr-fila .qr-celda { flex-shrink: 0; width: 22mm; height: 22mm; }
        .qr-print-sheet .qr-fila .qr-celda img { width: 22mm; height: 22mm; display: block; }
        .qr-print-sheet .qr-sheet-pie { margin-top: 14px; font-size: 7.5pt; color: #94A3B8; }
      `}</style>
    </>
  );
}
