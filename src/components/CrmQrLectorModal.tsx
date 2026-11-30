import { useEffect, useRef, useState, useCallback } from 'react';
import jsQR from 'jsqr';
import { supabase } from '../supabaseClient';
import { X, Loader2, AlertCircle, CheckCircle2, QrCode, ScanLine, LogOut, Keyboard } from 'lucide-react';

const SESION_KEY = 'crm_qr_sesion';
const SESION_MAX_HORAS = 12;

interface SesionGuardada { id: string; nombre: string; creadoEn: number; }

export interface ResultadoLectura {
  medicacionId: string;
  tomada: boolean;
  anotacion: string;
  registradoPorNombre: string;
}

interface Props {
  initialPin?: string;
  onRegistrada: (r: ResultadoLectura) => void;
  onClose: () => void;
}

function cargarSesion(): SesionGuardada | null {
  try {
    const raw = sessionStorage.getItem(SESION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SesionGuardada;
    if (!s?.id || Date.now() - s.creadoEn > SESION_MAX_HORAS * 3600 * 1000) { sessionStorage.removeItem(SESION_KEY); return null; }
    return s;
  } catch { return null; }
}

export default function CrmQrLectorModal({ initialPin, onRegistrada, onClose }: Props) {
  const [sesion, setSesion] = useState<SesionGuardada | null>(() => initialPin ? null : cargarSesion());
  const [pin, setPin] = useState(initialPin ?? '');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);

  const [camError, setCamError] = useState('');
  const [camLista, setCamLista] = useState(false);
  const [leyendo, setLeyendo] = useState(false);

  const [captura, setCaptura] = useState<{ token: string; residente: string; medicacion: string; pauta: string } | null>(null);
  const [enNo, setEnNo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; texto: string } | null>(null);
  const [manualToken, setManualToken] = useState('');
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    if (!initialPin || sesion) return;
    let activo = true;
    setPinLoading(true);
    supabase.rpc('iniciar_sesion_qr', { p_pin: initialPin.trim() })
      .then(({ data, error: rpcErr }) => {
        if (!activo) return;
        if (rpcErr) {
          setPinError('No se pudo iniciar el lector. Comprueba tu conexión e inténtalo de nuevo.');
          return;
        }
        if (!data?.[0]?.out_sesion_id) {
          setPinError('No se pudo iniciar el lector con el PIN validado.');
          return;
        }
        const nueva = { id: data[0].out_sesion_id as string, nombre: data[0].out_nombre as string, creadoEn: Date.now() };
        sessionStorage.setItem(SESION_KEY, JSON.stringify(nueva));
        setSesion(nueva);
      })
      .catch(() => { if (activo) setPinError('No se pudo iniciar el lector con el PIN validado.'); })
      .finally(() => { if (activo) setPinLoading(false); });
    return () => { activo = false; };
  }, [initialPin, sesion]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const pausadoRef = useRef(false);
  const ultimoTokenRef = useRef('');
  const ultimoTsRef = useRef(0);
  const capturaAbiertaRef = useRef(false);

  const validarPin = async () => {
    if (pin.trim().length < 4) { setPinError('Introduce tu PIN'); return; }
    setPinError(''); setPinLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('iniciar_sesion_qr', { p_pin: pin.trim() });
      if (rpcErr) { setPinError('No se pudo validar el PIN. Comprueba tu conexión e inténtalo de nuevo.'); return; }
      if (!data?.[0]?.out_sesion_id) { setPinError('PIN incorrecto'); return; }
      const nueva = { id: data[0].out_sesion_id as string, nombre: data[0].out_nombre as string, creadoEn: Date.now() };
      sessionStorage.setItem(SESION_KEY, JSON.stringify(nueva));
      setSesion(nueva);
    } catch {
      setPinError('PIN incorrecto');
    } finally { setPinLoading(false); }
  };

  const cerrarSesion = async () => {
    if (sesion) { try { await supabase.rpc('cerrar_sesion_qr', { p_sesion_id: sesion.id }); } catch { /* noop */ } }
    sessionStorage.removeItem(SESION_KEY);
    setSesion(null);
    setPin('');
  };

  const abrirCaptura = useCallback((token: string) => {
    pausadoRef.current = true;
    setLeyendo(false);
    setEnNo(false);
    setMotivo('');
    setFeedback(null);
    // Resolvemos el token a datos visibles vía RPC al confirmar; aquí mostramos genérico
    setCaptura({ token, residente: '', medicacion: '', pauta: '' });
    capturaAbiertaRef.current = true;
  }, []);

  const decidir = async (tomada: boolean) => {
    if (!captura || !sesion) return;
    if (!tomada && motivo.trim().length === 0) { setEnNo(true); return; }
    setGuardando(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('registrar_toma_qr', {
        p_sesion_id: sesion.id,
        p_token: captura.token,
        p_tomada: tomada,
        p_anotacion: tomada ? '' : motivo.trim(),
      });
      if (rpcErr) throw new Error(rpcErr.message);
      const r = (Array.isArray(data) ? data[0] : data) as { out_exito: boolean; out_mensaje: string; out_medicacion_id: string | null; out_residente: string; out_medicacion: string; out_tomada: boolean; out_registrado_por: string };
      if (!r?.out_exito) {
        setFeedback({ ok: false, texto: r?.out_mensaje ?? 'No se pudo registrar' });
      } else {
        setFeedback({ ok: true, texto: `${r.out_residente} · ${r.out_medicacion}: ${r.out_tomada ? 'SÍ tomada' : 'NO tomada'} — ${r.out_registrado_por}` });
        onRegistrada({ medicacionId: r.out_medicacion_id as string, tomada: r.out_tomada, anotacion: tomada ? '' : motivo.trim(), registradoPorNombre: r.out_registrado_por });
      }
      setCaptura(null);
      capturaAbiertaRef.current = false;
      pausadoRef.current = false;
      setLeyendo(true);
      ultimoTokenRef.current = '';
      setManualToken('');
      setTimeout(() => setFeedback(null), 2500);
    } catch (e) {
      const msg = e instanceof Error && e.message.includes('SESION_INVALIDA')
        ? 'Tu sesión ha caducado. Vuelve a poner el PIN.'
        : 'No se pudo registrar. Inténtalo de nuevo.';
      setFeedback({ ok: false, texto: msg });
      if (msg.includes('caducado')) { sessionStorage.removeItem(SESION_KEY); setSesion(null); }
      setCaptura(null);
      capturaAbiertaRef.current = false;
      pausadoRef.current = false;
    } finally { setGuardando(false); }
  };

  const resolverYAbrir = useCallback(async (token: string) => {
    // Vista previa mínima antes de decidir: pedimos solo la confirmación visual con datos del QR
    // mediante registrar más tarde; aquí mostramos el token corto y decidimos Sí/No directo.
    abrirCaptura(token);
  }, [abrirCaptura]);

  // Cámara + bucle de escaneo continuo
  useEffect(() => {
    if (!sesion) return;
    let cancelado = false;
    pausadoRef.current = false;

    const tick = () => {
      if (cancelado) return;
      rafRef.current = requestAnimationFrame(tick);
      if (pausadoRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) return;
      const ahora = Date.now();
      if (ahora - ultimoTsRef.current < 150) return;
      ultimoTsRef.current = ahora;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code?.data && code.data !== ultimoTokenRef.current) {
        ultimoTokenRef.current = code.data;
        void resolverYAbrir(code.data);
      }
    };

    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then((stream) => {
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
        setCamLista(true);
        setCamError('');
        setLeyendo(true);
        rafRef.current = requestAnimationFrame(tick);
      })
      .catch(() => {
        setCamError('No se pudo abrir la cámara. Permite el acceso o introduce el código manualmente.');
        setShowManual(true);
      });

    return () => {
      cancelado = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [sesion, resolverYAbrir]);

  if (!sesion && initialPin && pinLoading) {
    return (
      <div className="fixed inset-0 z-[95] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(4px)' }}>
        <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 text-center">
          <Loader2 size={22} className="animate-spin mx-auto mb-3" style={{ color: '#0369A1' }} />
          <p className="text-sm font-semibold" style={{ color: '#0F172A' }}>Preparando lector QR</p>
          <p className="text-xs mt-1" style={{ color: '#64748B' }}>Usando el PIN que ya has validado.</p>
        </div>
      </div>
    );
  }

  if (!sesion) {
    return (
      <div className="fixed inset-0 z-[95] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(4px)' }}>
        <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#EFF6FF' }}><QrCode size={18} style={{ color: '#0369A1' }} /></div>
              <h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>Lector de QR — Tratamientos</h3>
            </div>
            <button onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-slate-100" style={{ color: '#94A3B8' }}><X size={14} /></button>
          </div>
          <p className="text-xs mb-3" style={{ color: '#475569' }}>Pon tu PIN una vez y podrás escanear todos los QR seguidos sin repetirlo. Cada lectura quedará registrada a tu nombre.</p>
          <input
            autoFocus type="password" inputMode="numeric" maxLength={6} value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && validarPin()}
            placeholder="••••••"
            className="w-full px-4 py-2.5 rounded-xl text-sm outline-none text-center font-mono font-bold tracking-widest"
            style={{ border: '1.5px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#0F172A' }}
          />
          {pinError && <p className="mt-2 text-xs" style={{ color: '#DC2626' }}>{pinError}</p>}
          <button onClick={validarPin} disabled={pinLoading || pin.length < 4} className="mt-4 w-full py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0F172A' }}>
            {pinLoading && <Loader2 size={13} className="animate-spin" />}Empezar a escanear
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.72)', backdropFilter: 'blur(4px)' }}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-3.5 flex items-center justify-between flex-shrink-0" style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}>
          <div className="flex items-center gap-2">
            <ScanLine size={16} style={{ color: '#7DD3FC' }} />
            <div>
              <p className="text-white font-semibold text-sm">Escáner de medicación</p>
              <p className="text-white/60 text-xs">{sesion.nombre} · sesión activa</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={cerrarSesion} title="Cerrar sesión de PIN" className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#fff' }}><LogOut size={13} /></button>
            <button onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#fff' }}><X size={14} /></button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {feedback && (
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold" style={feedback.ok ? { backgroundColor: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' } : { backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA' }}>
              {feedback.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}{feedback.texto}
            </div>
          )}

          {!captura && (
            <div className="relative rounded-2xl overflow-hidden" style={{ backgroundColor: '#0F172A', aspectRatio: '4/3' }}>
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              {!camLista && !camError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <Loader2 size={22} className="animate-spin" style={{ color: '#7DD3FC' }} />
                  <p className="text-xs" style={{ color: '#94A3B8' }}>Abriendo cámara…</p>
                </div>
              )}
              {camLista && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-3/5 h-3/5 rounded-2xl" style={{ border: '2.5px solid rgba(125,211,252,0.85)', boxShadow: '0 0 0 9999px rgba(15,23,42,0.35)' }} />
                </div>
              )}
              {leyendo && <div className="absolute bottom-2 left-2 text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.2)', color: '#fff' }}>Procesando…</div>}
            </div>
          )}

          {camError && <p className="flex items-center gap-1.5 text-xs" style={{ color: '#DC2626' }}><AlertCircle size={12} />{camError}</p>}

          {captura && (
            <div className="rounded-2xl p-4 space-y-3" style={{ backgroundColor: '#F8FAFC', border: '1.5px solid #7DD3FC' }}>
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#0369A1' }}>QR detectado — confirma la toma</p>
              <p className="text-[11px] font-mono break-all" style={{ color: '#64748B' }}>{captura.token.slice(0, 16)}…</p>
              {!enNo ? (
                <div className="flex gap-2">
                  <button onClick={() => decidir(true)} disabled={guardando} className="flex-1 py-3 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#15803D', color: '#FFFFFF' }}>
                    {guardando ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Sí
                  </button>
                  <button onClick={() => setEnNo(true)} disabled={guardando} className="flex-1 py-3 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#FFFFFF', color: '#B91C1C', border: '1.5px solid #FECACA' }}>
                    No
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <input autoFocus type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && motivo.trim()) decidir(false); }} maxLength={300} placeholder="Motivo por el que no se toma" className="w-full px-3 py-2 rounded-lg text-xs outline-none" style={{ border: '1px solid #FECACA', backgroundColor: '#FFFFFF', color: '#0F172A' }} />
                  <div className="flex gap-2">
                    <button onClick={() => { setEnNo(false); setMotivo(''); }} className="flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#334155' }}>Volver</button>
                    <button onClick={() => decidir(false)} disabled={guardando || !motivo.trim()} className="flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#B91C1C', color: '#FFFFFF' }}>{guardando ? 'Guardando…' : 'Guardar NO tomada'}</button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <button onClick={() => setShowManual((v) => !v)} className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" style={{ color: '#64748B' }}>
              <Keyboard size={12} /> Introducir código a mano
            </button>
            {showManual && (
              <div className="mt-2 flex gap-2">
                <input type="text" value={manualToken} onChange={(e) => setManualToken(e.target.value)} placeholder="Código del QR" className="flex-1 px-3 py-2 rounded-lg text-xs outline-none font-mono" style={{ border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A' }} />
                <button onClick={() => manualToken.trim() && resolverYAbrir(manualToken.trim())} disabled={!manualToken.trim() || !!captura} className="px-3 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>Confirmar</button>
              </div>
            )}
          </div>

          <p className="text-[11px]" style={{ color: '#94A3B8' }}>Apunta a cada QR de la hoja impresa: se abrirá la confirmación Sí/No y luego seguirá escaneando sin pedir el PIN.</p>
        </div>
      </div>
    </div>
  );
}
