import { useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { ReactPptxViewer, setWasmSource } from '@extend-ai/react-pptx';
import '@extend-ai/react-pptx/styles.css';
import wasmUrl from '@extend-ai/react-pptx/pptx_wasm_bg.wasm?url';
import { downloadFromWasabi, getWasabiBlob } from '../lib/wasabi';

void setWasmSource(wasmUrl);

interface PptxPreviewProps {
  wasabiKey: string;
  filename: string | null;
  allowDownload?: boolean;
}

const MIME_BY_EXT: Record<string, string> = {
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export default function PptxPreview({ wasabiKey, filename, allowDownload = false }: PptxPreviewProps) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewerErrorCode, setViewerErrorCode] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFile(null);
    setLoading(true);
    setError('');
    setViewerErrorCode(null);

    const timeout = window.setTimeout(() => {
      if (!cancelled) setError('La carga está tardando demasiado. Comprueba tu conexión e inténtalo de nuevo.');
    }, 45000);

    getWasabiBlob(wasabiKey)
      .then((blob) => {
        if (cancelled) return;
        const safeFilename = filename || 'presentacion.pptx';
        const ext = /\.ppt$/i.test(safeFilename) ? 'ppt' : 'pptx';
        setFile(new File([blob], safeFilename, { type: MIME_BY_EXT[ext] }));
      })
      .catch(() => {
        if (!cancelled) setError('No se pudo cargar la presentación. Comprueba tu conexión e inténtalo de nuevo.');
      })
      .finally(() => {
        if (!cancelled) {
          window.clearTimeout(timeout);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [wasabiKey, filename, retryCount]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-sm" style={{ color: '#64748B' }}>
        <Loader2 size={22} className="animate-spin" />
        Cargando presentación...
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-xl p-8 text-sm text-center" style={{ backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
        <div className="flex items-center gap-2"><AlertCircle size={18} /> {error}</div>
        <button onClick={() => setRetryCount((count) => count + 1)} className="rounded-lg px-4 py-2 font-medium cursor-pointer" style={{ backgroundColor: '#B91C1C', color: '#FFFFFF' }}>Reintentar</button>
        {(allowDownload || viewerErrorCode === 'parse-failed') && <button onClick={() => void downloadFromWasabi(wasabiKey, filename || 'presentacion.pptx')} className="rounded-lg px-4 py-2 font-medium cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#B91C1C', border: '1px solid #FECACA' }}>Descargar presentación</button>}
      </div>
    );
  }

  if (!file) return null;

  const formatHint = /\.ppt$/i.test(file.name) ? 'ppt' : 'pptx';

  return (
    <div className="pptx-preview h-[min(72vh,760px)] min-h-[420px] overflow-hidden rounded-xl" style={{ backgroundColor: '#E2E8F0' }}>
      <ReactPptxViewer
        source={file}
        parseOptions={{ formatHint }}
        mode="continuous"
        defaultZoom="fit-width"
        showToolbar
        showThumbnails
        onError={(viewerError) => {
          setViewerErrorCode(viewerError.code);
          setError(
            viewerError.code === 'parse-failed'
              ? 'La presentación es válida, pero contiene elementos interactivos que este visor web no puede interpretar. Puedes descargarla para abrirla con PowerPoint.'
              : `No se puede previsualizar este archivo (${viewerError.code}). Comprueba que no esté protegido con contraseña o uses una función no compatible.`
          );
        }}
        renderError={(viewerError) => (
          <div className="p-6 text-sm text-center" style={{ color: '#B91C1C' }}>
            {viewerError.code === 'parse-failed'
              ? 'La presentación es válida, pero contiene elementos interactivos que este visor web no puede interpretar.'
              : `No se puede previsualizar este archivo (${viewerError.code}).`}
          </div>
        )}
      />
    </div>
  );
}
