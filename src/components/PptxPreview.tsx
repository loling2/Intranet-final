import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Maximize2, Minimize2 } from 'lucide-react';
import { ReactPptxViewer, setWasmSource, type PptxViewerController } from '@extend-ai/react-pptx';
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const previewRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PptxViewerController | null>(null);

  useEffect(() => {
    const syncFullscreenState = (): void => {
      setIsFullscreen(document.fullscreenElement === previewRef.current);
    };

    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState);
  }, []);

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

  const toggleFullscreen = async (): Promise<void> => {
    if (document.fullscreenElement === previewRef.current) {
      await document.exitFullscreen();
      return;
    }

    if (isFullscreen) {
      setIsFullscreen(false);
      return;
    }

    if (previewRef.current?.requestFullscreen) {
      try {
        await previewRef.current.requestFullscreen();
      } catch {
        setIsFullscreen(true);
      }
      return;
    }

    setIsFullscreen(true);
  };

  return (
    <div
      ref={previewRef}
      className={`pptx-preview relative min-h-[420px] overflow-hidden ${isFullscreen ? 'fixed inset-0 z-[100] h-screen w-screen rounded-none' : 'h-[min(72vh,760px)] rounded-xl'}`}
      style={{ backgroundColor: '#E2E8F0' }}
    >
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-lg shadow-md transition hover:scale-105"
        style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}
        aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Ver en pantalla completa'}
        title={isFullscreen ? 'Salir de pantalla completa' : 'Ver en pantalla completa'}
      >
        {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
      </button>
      {isFullscreen && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl px-3 py-2 shadow-lg" style={{ backgroundColor: 'rgba(15, 23, 42, 0.92)' }}>
          <button
            type="button"
            onClick={() => void viewerRef.current?.previous()}
            className="flex h-11 w-11 items-center justify-center rounded-lg transition hover:bg-white/20"
            style={{ color: '#FFFFFF' }}
            aria-label="Diapositiva anterior"
            title="Diapositiva anterior"
          >
            <ChevronLeft size={26} />
          </button>
          <span className="px-2 text-sm font-medium" style={{ color: '#FFFFFF' }}>Navegación</span>
          <button
            type="button"
            onClick={() => void viewerRef.current?.next()}
            className="flex h-11 w-11 items-center justify-center rounded-lg transition hover:bg-white/20"
            style={{ color: '#FFFFFF' }}
            aria-label="Siguiente diapositiva"
            title="Siguiente diapositiva"
          >
            <ChevronRight size={26} />
          </button>
        </div>
      )}
      <ReactPptxViewer
        ref={viewerRef}
        source={file}
        parseOptions={{ formatHint }}
        mode="continuous"
        defaultZoom="fit-width"
        showToolbar
        showThumbnails
        onReady={(controller) => { viewerRef.current = controller; }}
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
