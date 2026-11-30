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
          urls[e.medicacionId] = await QRCode.toDataURL(e.token, { width: 180, margin: 0, errorCorrectionLevel: 'M' });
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
      let y = 24;
      const fechaTxt = new Date(fechaIso + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

      const cabecera = () => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
        doc.text(`Plan de medicación — ${PAUTA_LABEL[pauta]}`, margin, y);
        y += 5.5;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
        doc.text(`Gerontalia · ${fechaTxt}`, margin, y);
        y += 9;
      };
      cabecera();

      let currentResidente = '';
      for (const e of entradas) {
        if (y > pageH - 30) { doc.addPage(); y = 20; }
        if (e.residente !== currentResidente) {
          if (y > pageH - 34) { doc.addPage(); y = 20; }
          y += 2;
          doc.setFillColor(241, 245, 249);
          doc.rect(margin, y - 4.5, pageW - margin * 2, 7, 'F');
          doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
          doc.text(e.residente, margin + 2, y);
          y += 7;
          currentResidente = e.residente;
        }
        const img = e.token ? qrUrls[e.medicacionId] : null;
        if (img) doc.addImage(img, 'PNG', pageW - margin - 16, y - 2, 14, 14);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
        doc.text(`${e.medicacion.nombre}${e.medicacion.dosis ? ` · ${e.medicacion.dosis}` : ''}`, margin + 2, y + 1, { maxWidth: pageW - margin * 2 - 22 });
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(`${e.tratamiento}${e.medicacion.frecuencia_horas ? ` · cada ${e.medicacion.frecuencia_horas} h` : ''}`, margin + 2, y + 5.5, { maxWidth: pageW - margin * 2 - 22 });
        doc.setTextColor(0, 0, 0);
        y += 10;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y - 3, pageW - margin, y - 3);
        y += 3;
        if (y > pageH - 26) { doc.addPage(); y = 20; }
      }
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
                          ? <img src={qrUrls[e.medicacionId]} alt={`QR ${e.medicacion.nombre}`} className="w-10 h-10 shrink-0" />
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
        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
          <h1 style={{ fontSize: '16pt', margin: 0 }}>Plan de medicación — {PAUTA_LABEL[pauta]}</h1>
          <p style={{ fontSize: '10pt', margin: '2px 0 0', color: '#475569' }}>Gerontalia · <span style={{ textTransform: 'capitalize' }}>{fechaTxt}</span></p>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
          <tbody>
            {(() => { currentResidente = ''; return entradas.map((e) => {
              const cambia = e.residente !== currentResidente;
              currentResidente = e.residente;
              return (
                <Fragment key={e.medicacionId}>
                  {cambia && (
                    <tr><td colSpan={2} style={{ backgroundColor: '#F1F5F9', fontWeight: 700, padding: '5px 8px', fontSize: '10pt', borderBottom: '1px solid #CBD5E1' }}>{e.residente}</td></tr>
                  )}
                  <tr>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid #E2E8F0', verticalAlign: 'top' }}>
                      <strong>{e.medicacion.nombre}</strong>{e.medicacion.dosis ? ` · ${e.medicacion.dosis}` : ''}
                      <br /><span style={{ color: '#475569', fontSize: '8pt' }}>{e.tratamiento}{e.medicacion.frecuencia_horas ? ` · cada ${e.medicacion.frecuencia_horas} h` : ''}</span>
                      <br /><span style={{ color: '#94A3B8', fontSize: '7pt' }}>Marcar: ☐ Sí &nbsp;&nbsp; ☐ No &nbsp;&nbsp; Hora: ______ &nbsp;&nbsp; Firma: ______</span>
                    </td>
                    <td style={{ width: '64px', padding: '6px 8px', borderBottom: '1px solid #E2E8F0', textAlign: 'center' }}>
                      {qrUrls[e.medicacionId] && <img src={qrUrls[e.medicacionId]} alt="" style={{ width: '56px', height: '56px' }} />}
                    </td>
                  </tr>
                </Fragment>
              );
            }); })()}
          </tbody>
        </table>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .qr-print-sheet, .qr-print-sheet * { visibility: visible !important; }
          .qr-print-sheet { display: block !important; position: absolute; inset: 0; padding: 24px; background: #fff; }
          @page { margin: 10mm; }
        }
      `}</style>
    </>
  );
}
