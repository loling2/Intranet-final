import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import {
  AlertCircle, ChevronRight, Clock, Download, Eye, FileText, Folder, FolderOpen,
  Globe, Lock, Trash2, Upload, X,
} from 'lucide-react';
import {
  ensureCrmFolder, listCrmFolderFiles, uploadCrmFile, getWasabiBlobUrl, downloadFromWasabi, deleteFromWasabi,
  type RrhhFile,
} from '../lib/wasabi';

interface Carpeta {
  id: string;
  residente_id: string;
  rol_profesional_id: string | null;
  codigo: string;
  nombre: string;
  es_general: boolean;
  wasabi_prefix: string;
}

interface Props {
  residenteId: string;
  canEdit: boolean;
}

export default function CrmResidenciasDocumentosModule({ residenteId, canEdit }: Props) {
  const [carpetas, setCarpetas] = useState<Carpeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [carpetaActual, setCarpetaActual] = useState<Carpeta | null>(null);
  const [files, setFiles] = useState<RrhhFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadCarpetas = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase
      .from('crm_residencias_carpetas_documentos')
      .select('id, residente_id, rol_profesional_id, codigo, nombre, es_general, wasabi_prefix')
      .eq('residente_id', residenteId)
      .order('es_general', { ascending: false })
      .order('nombre');
    if (queryError) {
      console.error('CRM-Residencias documentos carpetas load failed', queryError);
      setError('No se pudieron cargar las carpetas de documentos.');
      setCarpetas([]);
    } else {
      setCarpetas((data ?? []) as Carpeta[]);
    }
    setLoading(false);
  }, [residenteId]);

  useEffect(() => { loadCarpetas(); }, [loadCarpetas]);

  const openCarpeta = useCallback((carpeta: Carpeta) => {
    setCarpetaActual(carpeta);
    setFiles([]);
    setUploadError('');
    setLoadingFiles(true);
    listCrmFolderFiles(carpeta.wasabi_prefix)
      .then((listed) => setFiles(listed.filter((file) => !file.key.endsWith('.keep'))))
      .catch((cause) => { console.error('CRM-Residencias documentos list failed', cause); setFiles([]); })
      .finally(() => setLoadingFiles(false));
  }, []);

  const handlePreview = async (file: RrhhFile) => {
    try {
      const url = await getWasabiBlobUrl(file.key);
      window.open(url, '_blank', 'noopener,noreferrer');
      URL.revokeObjectURL(url);
    } catch (cause) {
      console.error('CRM-Residencias documentos preview failed', cause);
      setUploadError('No se pudo abrir el documento.');
    }
  };

  const handleDownload = async (file: RrhhFile) => {
    try {
      await downloadFromWasabi(file.key, file.name);
    } catch (cause) {
      console.error('CRM-Residencias documentos download failed', cause);
      setUploadError('No se pudo descargar el documento.');
    }
  };

  const handleDeleteFile = async (file: RrhhFile) => {
    if (!window.confirm(`¿Quieres eliminar el archivo «${file.name}»?`)) return;
    try {
      await deleteFromWasabi(file.key);
      if (carpetaActual) openCarpeta(carpetaActual);
    } catch (cause) {
      console.error('CRM-Residencias documentos delete failed', cause);
      setUploadError('No se pudo eliminar el archivo.');
    }
  };

  const addToQueue = (incoming: FileList | File[]) => {
    const incomingFiles = Array.from(incoming);
    setUploadQueue((previous) => {
      const names = new Set(previous.map((file) => file.name));
      return [...previous, ...incomingFiles.filter((file) => !names.has(file.name))];
    });
  };

  const handleUpload = async () => {
    if (!uploadQueue.length || !carpetaActual) return;
    setUploading(true);
    setUploadError('');
    try {
      await ensureCrmFolder(carpetaActual.wasabi_prefix);
      const failed: File[] = [];
      for (const file of uploadQueue) {
        try {
          await uploadCrmFile(file, `${carpetaActual.wasabi_prefix}${file.name}`);
        } catch (cause) {
          console.error('CRM-Residencias documentos upload failed', cause);
          failed.push(file);
        }
      }
      if (failed.length) {
        setUploadQueue(failed);
        setUploadError(`${failed.length} archivo(s) no se pudieron subir.`);
      } else {
        setUploadQueue([]);
      }
      openCarpeta(carpetaActual);
    } catch (cause) {
      console.error('CRM-Residencias documentos upload failed', cause);
      setUploadError('No se pudieron subir los archivos.');
    } finally {
      setUploading(false);
    }
  };

  if (carpetaActual) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button type="button" onClick={() => { setCarpetaActual(null); setFiles([]); }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Volver</button>
            <FolderOpen size={16} style={{ color: carpetaActual.es_general ? '#16A34A' : '#D97706' }} />
            <h3 className="font-bold text-sm truncate" style={{ color: '#0F172A' }}>{carpetaActual.nombre}</h3>
          </div>
          {canEdit && <button type="button" onClick={() => { setShowUpload(true); setUploadError(''); setUploadQueue([]); }} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Upload size={14} />Subir archivo</button>}
        </div>
        {uploadError && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{uploadError}</div>}
        {loadingFiles ? <div className="py-10 text-center"><Clock size={20} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-xs" style={{ color: '#64748B' }}>Cargando archivos...</p></div>
          : files.length === 0 ? <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><FolderOpen size={28} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} /><p className="text-sm" style={{ color: '#475569' }}>Esta carpeta está vacía.</p></div>
          : (
            <div className="space-y-2">
              {files.map((file) => (
                <div key={file.key} className="flex items-center gap-3 rounded-xl px-4 py-3" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                  <FileText size={17} style={{ color: '#0369A1' }} />
                  <span className="text-sm flex-1 min-w-0 truncate" style={{ color: '#0F172A' }}>{file.name}</span>
                  <span className="text-xs hidden sm:block" style={{ color: '#94A3B8' }}>{(file.size / 1024).toFixed(0)} KB</span>
                  <button type="button" onClick={() => handlePreview(file)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Ver"><Eye size={15} style={{ color: '#0369A1' }} /></button>
                  <button type="button" onClick={() => handleDownload(file)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Descargar"><Download size={15} style={{ color: '#0369A1' }} /></button>
                  {canEdit && <button type="button" onClick={() => handleDeleteFile(file)} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={15} style={{ color: '#DC2626' }} /></button>}
                </div>
              ))}
            </div>
          )}

        {showUpload && (
          <div className="fixed inset-0 z-[115] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}>
            <div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Subir archivos</h3>
                <button type="button" onClick={() => setShowUpload(false)} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button>
              </div>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="w-full rounded-xl border-2 border-dashed px-4 py-10 text-sm cursor-pointer" style={{ borderColor: '#A7F3D0', color: '#047857', backgroundColor: '#F0FDF4' }}>Pulsa para elegir archivos</button>
              <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(event) => { if (event.target.files?.length) addToQueue(event.target.files); if (fileInputRef.current) fileInputRef.current.value = ''; }} />
              {uploadQueue.length > 0 && <ul className="mt-3 space-y-1 max-h-40 overflow-y-auto">{uploadQueue.map((file) => <li key={file.name} className="text-xs" style={{ color: '#334155' }}>{file.name}</li>)}</ul>}
              {uploadError && <p className="text-xs mt-3" style={{ color: '#DC2626' }}>{uploadError}</p>}
              <div className="flex justify-end gap-2 mt-5">
                <button type="button" onClick={() => { setShowUpload(false); setUploadQueue([]); }} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button>
                <button type="button" onClick={handleUpload} disabled={uploading || uploadQueue.length === 0} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Upload size={14} />{uploading ? 'Subiendo...' : 'Subir'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>Documentos por puesto</h2>
        <p className="text-sm mt-1" style={{ color: '#64748B' }}>Cada profesional solo ve la carpeta «General» y la de su puesto de trabajo.</p>
      </div>
      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={14} />{error}</div>}
      {loading ? <div className="py-10 text-center"><Clock size={20} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando carpetas...</p></div>
        : carpetas.length === 0 ? <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Folder size={28} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} /><p className="text-sm" style={{ color: '#475569' }}>No hay carpetas disponibles.</p></div>
        : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {carpetas.map((carpeta) => (
              <button key={carpeta.id} type="button" onClick={() => openCarpeta(carpeta)} className="flex items-center gap-3 rounded-xl p-4 text-left cursor-pointer transition-all hover:shadow-md" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0" style={{ backgroundColor: carpeta.es_general ? '#F0FDF4' : '#FFFBEB' }}>
                  {carpeta.es_general ? <Globe size={18} style={{ color: '#16A34A' }} /> : <Lock size={18} style={{ color: '#D97706' }} />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm truncate" style={{ color: '#0F172A' }}>{carpeta.nombre}</p>
                  <p className="text-xs" style={{ color: carpeta.es_general ? '#16A34A' : '#D97706' }}>{carpeta.es_general ? 'Visible para todos' : 'Solo tu puesto'}</p>
                </div>
                <ChevronRight size={15} style={{ color: '#CBD5E1' }} />
              </button>
            ))}
          </div>
        )}
    </div>
  );
}
