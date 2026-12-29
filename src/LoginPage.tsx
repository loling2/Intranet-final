import { useState, useEffect, useRef } from 'react';
import { Building2, Landmark, Gem, Shield, ChevronDown, ChevronUp, ChevronLeft, ArrowRight, Eye, EyeOff, User, Lock, LogOut, Bell, FileText, Laptop, Award, ClipboardCheck, Car, QrCode, ScanLine, X, RefreshCw, AlertCircle, ShieldCheck, Search, Download, Folder, Tag, Zap, Users, KeyRound, Clock, Play, Square, Plane, Wrench, Camera, Trash2, Hash, CheckCircle2, GraduationCap, HelpCircle, Tablet, Timer, Send, Calendar, ToggleLeft, ToggleRight, UserCog, BookOpen, MapPin } from 'lucide-react';
import { APP_VERSION, isVersionNewer } from './version';
import type { LucideIcon } from 'lucide-react';
import { societies as staticSocieties, SocietyTheme } from './themes';
import { mockDocuments, mockCertificates, mockExams } from './mockData';
import type { Exam } from './mockData';
import MoodleCursosEmpleado from './components/MoodleCursosEmpleado';
import type { AppRole } from './supabaseClient';
type UserRole = AppRole;
import DocumentsCard from './DocumentsCard';
import DevicesCard from './DevicesCard';
import VehicleCard from './components/VehicleCard';
import CertificatesCard from './CertificatesCard';
import ExamsCard from './ExamsCard';
import PrevencionDocsCard from './PrevencionDocsCard';
import AdminPanel from './AdminPanel';
import RRHHPanel from './RRHHPanel';
import PrevencionPanel from './PrevencionPanel';
import AdministracionPanel from './AdministracionPanel';
import CoordinadorPanel from './components/CoordinadorPanel';
import CalidadPanel from './CalidadPanel';
import FormacionPanel from './FormacionPanel';
import CrmPanel from './components/CrmPanel';
import CrmResidenciasPanel from './components/CrmResidenciasPanel';
import MantenimientoPanel from './components/MantenimientoPanel';
import CrmQrLectorModal from './components/CrmQrLectorModal';
import CalidadDocsCard from './components/CalidadDocsCard';
import { supabase } from './supabaseClient';
import { AuthProvider } from './context/AuthContext';
import { SocietyProvider } from './context/SocietyContext';
import { downloadFromWasabi, uploadToWasabiKey } from './lib/wasabi';
import ChangePasswordModal from './components/ChangePasswordModal';
import ChangePinModal from './components/ChangePinModal';
import IncidenciasModule from './components/IncidenciasModule';
import MisFichajesView from './components/MisFichajesView';
import VacationsModule from './components/VacationsModule';
import HelpPanel from './components/HelpPanel';
import ProfileSwitcher, { type ProfileOption } from './components/ProfileSwitcher';

const BRAND_LOGO = '/image copy 4.png';

const iconMap: Record<string, LucideIcon> = {
  'building-2': Building2,
  landmark: Landmark,
  gem: Gem,
  shield: Shield,
};

// ─── Quick Vehicle Register Modal ───────────────────────────────────────────
type VehicleStatus = 'libre' | 'en_uso_mismo' | 'en_uso_otro';

interface VehicleInfo {
  id: string;
  matricula: string;
  marca: string;
  modelo: string;
  estado: string;
  current_user_nombre: string | null;
  current_km_inicio: number | null;
  kilometros_actuales: number;
  current_user_id?: string | null;
}

type JornadaAction = 'entrada' | 'salida' | 'permiso' | 'tratamiento_qr' | 'vehiculo' | 'incidencia_vehiculo' | 'reserva_vehiculo' | 'inicio_domicilio' | 'fin_domicilio';

function JornadaModal({ onClose }: { onClose: () => void }) {
  // ── Global steps: pin → menu → sub-flow ──
  const [step, setStep] = useState<'pin' | 'menu' | 'tratamiento_qr' | 'vehiculo_plate' | 'vehiculo_action' | 'incidencia_vehiculo' | 'fichaje_form' | 'pair_name' | 'pair_device' | 'reserva_vehiculo' | 'done'>('pin');
  const [pin, setPin] = useState('');
  const [usuarioPin, setUsuarioPin] = useState<any>(null);
  const [movilidadEnabled, setMovilidadEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [doneMsg, setDoneMsg] = useState('');
  const [doneColor, setDoneColor] = useState('#16A34A');

  // ── Fichaje state ──
  const [fichajeAction, setFichajeAction] = useState<JornadaAction | null>(null);

  // ── Vehicle state ──
  const [plate, setPlate] = useState('');
  const [plateOptions, setPlateOptions] = useState<{ matricula: string; marca: string; modelo: string }[]>([]);
  const [plateDropdownOpen, setPlateDropdownOpen] = useState(false);
  const [vehicle, setVehicle] = useState<VehicleInfo | null>(null);
  const [vehicleStatus, setVehicleStatus] = useState<VehicleStatus>('libre');
  const [km, setKm] = useState('');
  const [numeroPersonas, setNumeroPersonas] = useState('1');
  const [motivoUso, setMotivoUso] = useState('');

  // ── Incident state ──
  const [incidentTitle, setIncidentTitle] = useState('');
  const [incidentDescription, setIncidentDescription] = useState('');
  const [incidentPhotos, setIncidentPhotos] = useState<File[]>([]);
  const [incidentVehiclePlate, setIncidentVehiclePlate] = useState('');
  const [incidentPlateOptions, setIncidentPlateOptions] = useState<{ matricula: string; marca: string; modelo: string }[]>([]);
  const [incidentPlateDropdownOpen, setIncidentPlateDropdownOpen] = useState(false);
  const [fichajeNota, setFichajeNota] = useState('');

  // ── Reservation state ──
  const [reservaPlate, setReservaPlate] = useState('');
  const [reservaPlateOptions, setReservaPlateOptions] = useState<{ matricula: string; marca: string; modelo: string; id: string }[]>([]);
  const [reservaPlateDropdownOpen, setReservaPlateDropdownOpen] = useState(false);
  const [reservaVehicleId, setReservaVehicleId] = useState<string | null>(null);
  const [reservaDate, setReservaDate] = useState('');
  const [reservaShift, setReservaShift] = useState<'turno_1' | 'turno_2'>('turno_1');
  const [reservaExtraordinary, setReservaExtraordinary] = useState(false);
  const [reservaMotivo, setReservaMotivo] = useState('');

  // ── Reservation calendar state ──
  const [reservaCalMonth, setReservaCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [reservaAvail, setReservaAvail] = useState<Record<string, { turno_1: boolean; turno_2: boolean; is_full: boolean }>>({});
  const [reservaAvailLoading, setReservaAvailLoading] = useState(false);

  const fetchReservaAvail = async (vehicleId: string | null, monthDate: Date) => {
    if (!vehicleId) { setReservaAvail({}); return; }
    setReservaAvailLoading(true);
    try {
      const monthStr = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}-01`;
      const { data, error } = await supabase.rpc('get_vehicle_reservation_availability', {
        p_vehicle_id: vehicleId,
        p_month_start: monthStr,
      });
      if (error) throw error;
      const map: Record<string, { turno_1: boolean; turno_2: boolean; is_full: boolean }> = {};
      for (const row of (data ?? []) as any[]) {
        const dStr = (row.date as string).slice(0, 10);
        map[dStr] = { turno_1: !!row.turno_1_reserved, turno_2: !!row.turno_2_reserved, is_full: !!row.is_full };
      }
      setReservaAvail(map);
    } catch { setReservaAvail({}); }
    finally { setReservaAvailLoading(false); }
  };

  useEffect(() => {
    if (step === 'reserva_vehiculo' && reservaVehicleId) {
      fetchReservaAvail(reservaVehicleId, reservaCalMonth);
    }
  }, [step, reservaVehicleId, reservaCalMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const [deviceAuthorized, setDeviceAuthorized] = useState(true);
  const [fichajeMode, setFichajeMode] = useState<string>('any');

  // ── Device pairing state ──
  const [pairingDeviceName, setPairingDeviceName] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingExpires, setPairingExpires] = useState<number>(0);
  const [pairingSent, setPairingSent] = useState(false);
  const [confirmCodeInput, setConfirmCodeInput] = useState('');
  const [pairingRequestId, setPairingRequestId] = useState<string | null>(null);
  const [pairingTimer, setPairingTimer] = useState(300);
  const pairingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const genPairingCode = (): string => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  };

  useEffect(() => {
    if (step === 'pair_device' && pairingExpires > 0) {
      pairingIntervalRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((pairingExpires - Date.now()) / 1000));
        setPairingTimer(remaining);
        if (remaining === 0 && pairingIntervalRef.current) {
          clearInterval(pairingIntervalRef.current);
          pairingIntervalRef.current = null;
        }
      }, 1000);
      return () => { if (pairingIntervalRef.current) { clearInterval(pairingIntervalRef.current); pairingIntervalRef.current = null; } };
    }
  }, [step, pairingExpires]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStartPairing = () => {
    setPairingDeviceName('');
    setPairingCode('');
    setPairingSent(false);
    setConfirmCodeInput('');
    setPairingRequestId(null);
    setError('');
    setStep('pair_name');
  };

  const handleGeneratePairingCode = () => {
    if (!pairingDeviceName.trim()) { setError('Introduce un nombre para el dispositivo'); return; }
    const code = genPairingCode();
    setPairingCode(code);
    setPairingExpires(Date.now() + 5 * 60 * 1000);
    setPairingTimer(300);
    setPairingSent(false);
    setConfirmCodeInput('');
    setPairingRequestId(null);
    setError('');
    setStep('pair_device');
  };

  const handleSendPairingRequest = async () => {
    if (!pairingCode) return;
    setError('');
    setLoading(true);
    try {
      const { data, error: insErr } = await supabase
        .from('device_pairing_requests')
        .insert({
          device_key: getDeviceKey(),
          device_code: pairingCode,
          device_info: getDeviceInfo(),
          site_name: pairingDeviceName.trim(),
          status: 'pending',
          expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        })
        .select('id')
        .single();
      if (insErr) throw new Error(insErr.message);
      setPairingRequestId(data.id);
      setPairingSent(true);
    } catch (e: any) { setError(e.message ?? 'Error al enviar solicitud'); }
    finally { setLoading(false); }
  };

  const handleConfirmPairing = async () => {
    if (!confirmCodeInput.trim() || !pairingRequestId) return;
    setError('');
    setLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('complete_device_pairing', {
        p_request_id: pairingRequestId,
        p_device_key: getDeviceKey(),
        p_confirm_code: confirmCodeInput.trim(),
      });
      if (rpcErr) throw new Error(rpcErr.message);
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.success) throw new Error(result?.error_msg ?? 'No se pudo completar el emparejamiento');

      // Re-check device authorization so the warning clears immediately
      if (usuarioPin) {
        const { data: devData } = await supabase.rpc('kiosk_check_device_by_profile', {
          p_device_key: getDeviceKey(),
          p_user_profile_id: usuarioPin.id,
        });
        setDeviceAuthorized(devData?.authorized ?? false);
        setFichajeMode(devData?.mode ?? usuarioPin?.fichaje_mode ?? 'kiosk_only');
      }

      setDoneMsg('Dispositivo registrado correctamente. Ya puede utilizarse para fichar.');
      setDoneColor('#16A34A');
      setStep('done');
    } catch (e: any) { setError(e.message ?? 'Error al validar código'); }
    finally { setLoading(false); }
  };

  // ── Plate search helper ──
  const searchPlates = async (query: string, setter: typeof setPlateOptions) => {
    if (!query.trim()) { setter([]); return; }
    const { data } = await supabase
      .from('vehicles')
      .select('matricula,marca,modelo')
      .ilike('matricula', `%${query.trim()}%`)
      .limit(6);
    setter((data ?? []) as { matricula: string; marca: string; modelo: string }[]);
  };

  const VEHICULOS_DEPARTAMENTO_ID = '172f43e7-f3dc-4207-98dc-b9c9bb6d3cfb';
  const inputStyle = { border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' };

  // ── PIN validation ──
  const handleValidatePin = async () => {
    if (!pin.trim()) return;
    setError('');
    setLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('validate_vehicle_pin_with_mobility', { p_pin: pin.trim() });
      if (rpcErr || !data?.[0]) { setError('PIN incorrecto o no encontrado'); return; }
      // Store the entered PIN alongside the profile so it can be forwarded to web_register_fichaje
      setUsuarioPin({ ...data[0], pin: pin.trim() });
      setMovilidadEnabled(!!data[0].movilidad_enabled);
      const { data: devData } = await supabase.rpc('kiosk_check_device_by_profile', {
        p_device_key: getDeviceKey(),
        p_user_profile_id: data[0].id,
      });
      setDeviceAuthorized(devData?.authorized ?? false);
      setFichajeMode(devData?.mode ?? data[0]?.fichaje_mode ?? 'kiosk_only');
      prefetchGPS();
      setStep('menu');
    } catch { setError('Error al validar PIN'); }
    finally { setLoading(false); }
  };

  // ── Device info helper ──
  const getDeviceInfo = () => {
    const ua = navigator.userAgent;
    const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
    const tablet = /iPad|Android(?!.*Mobile)/i.test(ua);
    const type = tablet ? 'Tablet' : mobile ? 'Móvil' : 'Escritorio';
    const browser = /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : /Edge/i.test(ua) ? 'Edge' : 'Navegador';
    const os = /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Android/i.test(ua) ? 'Android' : /iOS|iPhone|iPad/i.test(ua) ? 'iOS' : /Linux/i.test(ua) ? 'Linux' : 'Sistema';
    return `${type} · ${browser} · ${os}`;
  };

  const getDeviceKey = (): string => {
    let key = localStorage.getItem('app_device_key');
    if (!key) {
      key = `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('app_device_key', key);
    }
    return key;
  };

  const getGeolocation = (): Promise<{ ubicacion: string; lat: number; lon: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(null); return; }
      const timer = setTimeout(() => resolve(null), 15000);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          resolve({
            ubicacion: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          });
        },
        () => { clearTimeout(timer); resolve(null); },
        { timeout: 15000, maximumAge: 30000, enableHighAccuracy: true }
      );
    });

  // Pre-fetch GPS as soon as PIN is validated so it's ready when the user presses a button
  const cachedGeoRef = useRef<{ ubicacion: string; lat: number; lon: number } | null>(null);
  const prefetchGPS = () => {
    getGeolocation().then((geo) => { cachedGeoRef.current = geo; });
  };

  // ── Fichaje save ──
  const handleSaveFichaje = async (tipo: JornadaAction) => {
    if (!usuarioPin) return;
    setError('');
    setLoading(true);
    try {
      const tipoEvento = tipo === 'entrada' ? 'entrada'
        : tipo === 'salida' ? 'salida'
        : 'permiso';

      // Every mobile fichaje must include a fresh GPS position when needed
      let geo = cachedGeoRef.current;
      if (!geo) geo = await getGeolocation();
      if (!geo) {
        setError(`No se pudo obtener tu ubicación GPS. Activa la ubicación e inténtalo de nuevo. Sin ubicación no se puede registrar la ${tipo === 'entrada' ? 'entrada' : 'salida'}.`);
        setLoading(false);
        return;
      }

      const { data: rpcData, error: rpcErr } = await supabase.rpc('web_register_fichaje', {
        p_tipo_evento: tipoEvento,
        p_latitud: geo?.lat ?? null,
        p_longitud: geo?.lon ?? null,
        p_ubicacion: geo?.ubicacion ?? null,
        p_dispositivo: getDeviceInfo(),
        p_user_agent: navigator.userAgent,
        p_device_key: getDeviceKey(),
        p_es_manual: false,
        p_pin: usuarioPin.pin,
      });
      if (rpcErr || !rpcData || rpcData.length === 0) {
        const msg = rpcData?.[0]?.error_msg || rpcErr?.message || 'Error al registrar';
        throw new Error(msg);
      }
      const result = rpcData[0] as { success: boolean; tipo: string; nombre_empleado: string; error_msg: string };
      if (!result.success) {
        const msg = result.error_msg || 'Error al registrar';
        if (msg === 'DEVICE_NOT_AUTHORIZED') {
          throw new Error('Dispositivo no autorizado. Contacta con RRHH para registrar este dispositivo.');
        } else if (msg === 'LOCATION_REQUIRED') {
          throw new Error(`No se pudo obtener tu ubicación GPS. Sin ubicación no se puede registrar la ${tipo === 'entrada' ? 'entrada' : 'salida'}.`);
        } else if (msg === 'PIN_INCORRECTO') {
          throw new Error('PIN incorrecto. Introduce tu PIN de nuevo.');
        } else {
          throw new Error(msg);
        }
      }
      const actualTipo = result.tipo || tipoEvento;
      const actualTipoLabel = actualTipo === 'entrada' ? 'Entrada'
        : actualTipo === 'salida' ? 'Salida'
        : actualTipo === 'pausa_inicio' ? 'Descanso iniciado'
        : actualTipo === 'pausa_fin' ? 'Descanso finalizado'        : 'Permiso';
      const alternatedMessage = actualTipo !== tipoEvento
        ? `El sistema ha registrado ${actualTipoLabel.toLowerCase()} porque ya había una entrada abierta.`
        : `${actualTipoLabel} registrada`;
      setDoneMsg(`${alternatedMessage} — ${usuarioPin.nombre}`);
      setDoneColor(tipo === 'salida' ? '#DC2626' : '#16A34A');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error al registrar'); }
    finally { setLoading(false); }
  };

  // ── Domicilio save (Movilidad) ──
  const handleSaveDomicilio = async (tipo: 'inicio_domicilio' | 'fin_domicilio') => {
    if (!usuarioPin) return;
    setError('');
    setLoading(true);
    try {
      let geo = cachedGeoRef.current;
      if (!geo) geo = await getGeolocation();
      if (!geo) {
        setError('No se pudo obtener tu ubicación GPS. Activa la ubicación e inténtalo de nuevo. Sin ubicación no se puede registrar el domicilio.');
        setLoading(false);
        return;
      }
      const { data: rpcData, error: rpcErr } = await supabase.rpc('register_fichaje_domicilio_with_pin', {
        p_tipo_evento: tipo,
        p_latitud: geo.lat,
        p_longitud: geo.lon,
        p_ubicacion: geo.ubicacion,
        p_dispositivo: getDeviceInfo(),
        p_pin: usuarioPin.pin,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      const result = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      if (!result?.success) {
        const msg = result?.error_msg || 'Error al registrar';
        if (msg === 'LOCATION_REQUIRED') {
          throw new Error('No se pudo obtener tu ubicación GPS. Sin ubicación no se puede registrar el domicilio.');
        } else if (msg === 'PIN_INCORRECTO') {
          throw new Error('PIN incorrecto. Introduce tu PIN de nuevo.');
        } else if (msg === 'MOVILIDAD_NO_AUTORIZADA') {
          throw new Error('Tu perfil no tiene la movilidad activada. Contacta con RRHH.');
        } else {
          throw new Error(msg);
        }
      }
      setDoneMsg(tipo === 'inicio_domicilio'
        ? `Inicio de domicilio registrado — ${usuarioPin.nombre}`
        : `Fin de domicilio registrado — ${usuarioPin.nombre}`);
      setDoneColor(tipo === 'inicio_domicilio' ? '#16A34A' : '#DC2626');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error al registrar'); }
    finally { setLoading(false); }
  };

  // ── Vehicle plate search ──
  const handleSearchPlate = async () => {
    if (!plate.trim()) return;
    setError('');
    setLoading(true);
    try {
      const { data, error: vErr } = await supabase
        .from('vehicles')
        .select('id,matricula,marca,modelo,estado,current_user_id,current_user_nombre,current_km_inicio,kilometros_actuales')
        .eq('matricula', plate.trim().toUpperCase())
        .maybeSingle();
      if (vErr) throw new Error(vErr.message);
      if (!data) throw new Error(`Matrícula ${plate.trim().toUpperCase()} no encontrada`);
      setVehicle(data as VehicleInfo);
      const status: VehicleStatus = data.estado === 'libre' ? 'libre' : data.current_user_id === usuarioPin?.id ? 'en_uso_mismo' : 'en_uso_otro';
      setVehicleStatus(status);
      setStep('vehiculo_action');
    } catch (err: any) { setError(err.message ?? 'Error al buscar'); }
    finally { setLoading(false); }
  };

  // ── Vehicle start ──
  const handleVehicleStart = async () => {
    if (!vehicle || !usuarioPin) return;
    setError('');
    const kmVal = parseInt(km, 10);
    if (isNaN(kmVal)) { setError('Kilometraje inválido'); return; }
    if (kmVal < (vehicle.kilometros_actuales ?? 0)) { setError(`Los km no pueden ser inferiores a ${vehicle.kilometros_actuales}`); return; }
    if (!motivoUso.trim()) { setError('Debe indicar el motivo del uso'); return; }
    setLoading(true);
    try {
      const now = new Date().toISOString();
      const { error: logErr } = await supabase.from('vehicle_logs').insert({
        vehicle_id: vehicle.id, user_id: usuarioPin.id, user_nombre: usuarioPin.nombre,
        fecha_inicio: now, km_inicio: kmVal, numero_personas: Number(numeroPersonas),
        tipo: 'normal', motivo: motivoUso.trim(),
      });
      if (logErr) throw new Error(logErr.message);
      const { error: vStartErr } = await supabase.from('vehicles').update({
        estado: 'en_uso', current_user_id: usuarioPin.id, current_user_nombre: usuarioPin.nombre,
        current_km_inicio: kmVal, current_fecha_inicio: now, kilometros_actuales: kmVal,
      }).eq('id', vehicle.id);
      if (vStartErr) throw new Error(vStartErr.message);
      setVehicle(null);
      setKm('');
      setMotivoUso('');
      setNumeroPersonas(1);
      setDoneMsg(`Uso iniciado — ${vehicle.matricula} · ${usuarioPin.nombre} · ${kmVal} km`);
      setDoneColor('#16A34A');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error'); }
    finally { setLoading(false); }
  };

  // ── Vehicle finish ──
  const handleVehicleFinish = async () => {
    if (!vehicle || !usuarioPin) return;
    setError('');
    const kmVal = parseInt(km, 10);
    if (isNaN(kmVal)) { setError('Kilometraje inválido'); return; }
    if (kmVal < (vehicle.kilometros_actuales ?? 0)) { setError(`Los km no pueden ser inferiores a ${vehicle.kilometros_actuales}`); return; }
    setLoading(true);
    try {
      const now = new Date().toISOString();
      const { data: openLog, error: selLogErr } = await supabase.from('vehicle_logs').select('id,km_inicio,fecha_inicio')
        .eq('vehicle_id', vehicle.id).is('fecha_fin', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (selLogErr) throw new Error(selLogErr.message);
      if (openLog) {
        const duracion = Math.round((new Date(now).getTime() - new Date(openLog.fecha_inicio).getTime()) / 60000);
        const { error: logUpdErr } = await supabase.from('vehicle_logs').update({ fecha_fin: now, km_fin: kmVal, duracion_minutos: duracion }).eq('id', openLog.id);
        if (logUpdErr) throw new Error(logUpdErr.message);
      }
      const { error: vFinErr } = await supabase.from('vehicles').update({
        estado: 'libre', current_user_id: null, current_user_nombre: null,
        current_km_inicio: null, current_fecha_inicio: null, kilometros_actuales: kmVal,
      }).eq('id', vehicle.id);
      if (vFinErr) throw new Error(vFinErr.message);
      setVehicle(null);
      setKm('');
      setVehicleStatus('libre');
      setDoneMsg(`Uso finalizado — ${vehicle.matricula} · ${kmVal} km`);
      setDoneColor('#2563EB');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error'); }
    finally { setLoading(false); }
  };

  // ── Vehicle incident ──
  const handleVehicleIncident = async () => {
    const mat = (incidentVehiclePlate || vehicle?.matricula || '').trim().toUpperCase();
    if (!incidentTitle.trim() || !incidentDescription.trim()) { setError('Título y descripción requeridos'); return; }
    if (!mat) { setError('Indica la matrícula del vehículo'); return; }
    setError('');
    setLoading(true);
    try {
      // Upload photos to Wasabi under vehiculos/<matricula>/
      const photoKeys: string[] = [];
      for (const photo of incidentPhotos) {
        const ext = photo.name.split('.').pop() ?? 'jpg';
        const key = `vehiculos/${mat}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        await uploadToWasabiKey(photo, key);
        photoKeys.push(key);
      }

      const vehicleData = vehicle ?? (await supabase.from('vehicles').select('id').eq('matricula', mat).maybeSingle()).data;

      const { error: incErr } = await supabase.from('incidencias').insert({
        titulo: `[${mat}] ${incidentTitle.trim()}`,
        descripcion: incidentDescription.trim(),
        estado: 'pendiente',
        vehicle_id: vehicleData?.id ?? null,
        matricula: mat,
        creado_por_id: usuarioPin?.id ?? null,
        creado_por_nombre: usuarioPin?.nombre ?? 'Usuario',
        departamento_id: VEHICULOS_DEPARTAMENTO_ID,
        departamento_nombre: 'Vehiculos',
        fecha_creacion: new Date().toISOString(),
        fotos_urls: photoKeys,
      });
      if (incErr) throw new Error(incErr.message);
      setDoneMsg(`Incidencia registrada — ${mat} · ${photoKeys.length} foto(s)`);
      setDoneColor('#D97706');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error'); }
    finally { setLoading(false); }
  };

  // ── Fichaje incident ──
  const handleFichajeIncident = async () => {
    if (!fichajeNota.trim()) { setError('Describe la incidencia'); return; }
    setError('');
    setLoading(true);
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('web_register_fichaje', {
        p_tipo_evento: 'entrada',
        p_latitud: cachedGeoRef.current?.lat ?? null,
        p_longitud: cachedGeoRef.current?.lon ?? null,
        p_ubicacion: cachedGeoRef.current?.ubicacion ?? null,
        p_dispositivo: getDeviceInfo(),
        p_user_agent: navigator.userAgent,
        p_device_key: getDeviceKey(),
        p_es_manual: true,
        p_nota_correccion: fichajeNota.trim(),
        p_pin: usuarioPin?.pin,
      });
      if (rpcErr || !rpcData || rpcData.length === 0) {
        const msg = rpcData?.[0]?.error_msg || rpcErr?.message || 'Error al registrar';
        throw new Error(msg);
      }
      const result = rpcData[0] as { success: boolean; tipo: string; nombre_empleado: string; error_msg: string };
      if (!result.success) {
        const msg = result.error_msg || 'Error al registrar';
        if (msg === 'DEVICE_NOT_AUTHORIZED') {
          throw new Error('Dispositivo no autorizado. Contacta con RRHH para registrar este dispositivo.');
        } else if (msg === 'PIN_INCORRECTO') {
          throw new Error('PIN incorrecto. Introduce tu PIN de nuevo.');
        } else {
          throw new Error(msg);
        }
      }
      setDoneMsg('Incidencia de fichaje registrada correctamente');
      setDoneColor('#7C3AED');
      setStep('done');
    } catch (err: any) { setError(err.message ?? 'Error'); }
    finally { setLoading(false); }
  };

  

  const MENU_ACTIONS: { id: JornadaAction; label: string; icon: LucideIcon; color: string; bg: string; border: string }[] = [
    { id: 'entrada',             label: 'Entrada',             icon: Play,        color: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0' },
    { id: 'salida',              label: 'Salida',              icon: Square,      color: '#DC2626', bg: '#FEF2F2', border: '#FECACA' },
    { id: 'permiso',             label: 'Permiso',             icon: Plane,       color: '#7C3AED', bg: '#F5F3FF', border: '#DDD6FE' },
    { id: 'tratamiento_qr',      label: 'Leer QR',              icon: ScanLine,    color: '#0369A1', bg: '#EFF6FF', border: '#BFDBFE' },
    ...(movilidadEnabled ? [
      { id: 'inicio_domicilio' as JornadaAction, label: 'Inicio Domicilio', icon: MapPin,        color: '#047857', bg: '#ECFDF5', border: '#A7F3D0' },
      { id: 'fin_domicilio' as JornadaAction,    label: 'Fin Domicilio',    icon: MapPin,        color: '#B45309', bg: '#FEF3C7', border: '#FDE68A' },
    ] : []),
    { id: 'vehiculo',            label: 'Vehículo',            icon: Car,         color: '#0F172A', bg: '#F8FAFC', border: '#E2E8F0' },
    { id: 'reserva_vehiculo',    label: 'Reserva Vehículo',    icon: Calendar,    color: '#0369A1', bg: '#EFF6FF', border: '#BFDBFE' },
    { id: 'incidencia_vehiculo', label: 'Incidencia Vehículo', icon: Wrench,      color: '#EA580C', bg: '#FFF7ED', border: '#FED7AA' },
  ];

  const errBox = error ? (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
      <AlertCircle size={13} style={{ color: '#DC2626' }} />
      <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
    </div>
  ) : null;

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}>
      <div className="bg-white rounded-2xl max-w-md w-full mx-4 shadow-2xl flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 flex items-center justify-between flex-shrink-0" style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}>
          <div className="flex items-center gap-2">
            <Clock size={18} className="text-white" />
            <div>
              <h2 className="text-white font-semibold text-sm">Registro de Jornada</h2>
              <p className="text-white/60 text-xs">Acceso rápido sin login</p>
              <span className="text-white/30 text-[10px] font-mono">v{APP_VERSION.replace('v', '')}</span>
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#fff' }}>
            <X size={14} />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">

          {step === 'done' && (
            <div className="text-center py-4">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: `${doneColor}18`, border: `2px solid ${doneColor}44` }}>
                <Clock size={24} style={{ color: doneColor }} />
              </div>
              <p className="font-semibold" style={{ color: doneColor }}>{doneMsg}</p>
              <button onClick={onClose} className="mt-5 w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}>
                Cerrar
              </button>
            </div>
          )}

          {step === 'pin' && (
            <>
              <div className="flex flex-col items-center py-5 rounded-xl" style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1' }}>
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3 overflow-hidden" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                  <img src={BRAND_LOGO} alt="Resican" className="w-full h-full object-contain p-1" />
                </div>
                <p className="text-sm font-medium" style={{ color: '#1E293B' }}>Introduce tu PIN de acceso</p>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>PIN</label>
                <input
                  type="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onKeyDown={(e) => e.key === 'Enter' && handleValidatePin()}
                  placeholder="••••••"
                  maxLength={6}
                  inputMode="numeric"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none text-center font-mono font-bold tracking-widest"
                  style={{ ...inputStyle, fontSize: '18px', WebkitTextSecurity: 'disc' } as React.CSSProperties}
                />
              </div>
              {errBox}
              <div className="flex gap-3">
                <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Cancelar</button>
                <button onClick={handleValidatePin} disabled={loading || pin.length < 4} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0F172A' }}>
                  {loading && <RefreshCw size={13} className="animate-spin" />}
                  Validar PIN
                </button>
              </div>
            </>
          )}

          {step === 'menu' && (
            <>
              <div className="flex items-center gap-3 px-4 py-3 rounded-xl" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold" style={{ backgroundColor: '#065F46', color: '#fff' }}>
                  {usuarioPin?.nombre?.[0]?.toUpperCase() ?? 'U'}
                </div>
                <p className="text-sm font-semibold" style={{ color: '#15803D' }}>{usuarioPin?.nombre}</p>
              </div>
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#94A3B8' }}>Selecciona una acción</p>
              {!deviceAuthorized && (
                <div className="rounded-xl p-3" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
                  <div className="flex items-start gap-2">
                    <AlertCircle size={14} style={{ color: '#DC2626', flexShrink: 0, marginTop: 1 }} />
                    <p className="text-xs" style={{ color: '#DC2626' }}>
                      {fichajeMode === 'kiosk_only'
                        ? 'Este empleado solo puede fichar desde un kiosco autorizado. Las demás funciones siguen disponibles.'
                        : fichajeMode === 'kiosk_or_corporate'
                        ? 'Este empleado solo puede fichar desde un kiosco o un dispositivo registrado. Las demás funciones siguen disponibles.'
                        : 'Este dispositivo no está autorizado para fichar. Contacta con RRHH para autorizarlo.'}
                    </p>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {MENU_ACTIONS.filter((action) => {
                  const isFichaje = ['entrada', 'salida', 'permiso'].includes(action.id);
                  return !isFichaje || deviceAuthorized;
                }).map((action) => {
                  const isDomicilio = action.id === 'inicio_domicilio' || action.id === 'fin_domicilio';
                  const Icon = action.icon;
                  const isFichaje = ['entrada', 'salida', 'permiso'].includes(action.id);
                  return (
                    <button
                      key={action.id}
                      onClick={() => {
                        setError('');
                        if (isFichaje) {
                          handleSaveFichaje(action.id);
                        } else if (isDomicilio) {
                          handleSaveDomicilio(action.id as 'inicio_domicilio' | 'fin_domicilio');
                        } else if (action.id === 'tratamiento_qr') {
                          setStep('tratamiento_qr');
                        } else if (action.id === 'vehiculo') {
                          setStep('vehiculo_plate');
                        } else if (action.id === 'incidencia_vehiculo') {
                          setStep('incidencia_vehiculo');
                        } else if (action.id === 'reserva_vehiculo') {
                          setReservaPlate(''); setReservaVehicleId(null); setReservaDate(''); setReservaShift('turno_1'); setReservaExtraordinary(false); setReservaMotivo('');
                          setStep('reserva_vehiculo');
                        }
                      }}
                      disabled={loading}
                      className="flex flex-col items-center gap-2 p-3 rounded-xl cursor-pointer transition-all hover:scale-[1.02] disabled:opacity-60"
                      style={{ backgroundColor: action.bg, border: `1.5px solid ${action.border}` }}
                    >
                      <Icon size={20} style={{ color: action.color }} />
                      <span className="text-xs font-semibold" style={{ color: action.color }}>{action.label}</span>
                    </button>
                  );
                })}
              </div>
              {loading && <div className="flex items-center justify-center gap-2 py-2"><RefreshCw size={14} className="animate-spin" style={{ color: '#94A3B8' }} /><p className="text-xs" style={{ color: '#94A3B8' }}>Registrando...</p></div>}
              {errBox}
            </>
          )}

          {step === 'tratamiento_qr' && usuarioPin && (
            <CrmQrLectorModal
              initialPin={usuarioPin.pin}
              onRegistrada={() => undefined}
              onClose={() => { setError(''); setStep('menu'); }}
            />
          )}

          {step === 'pair_name' && (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                <Tablet size={14} style={{ color: '#0369A1' }} />
                <p className="text-xs font-semibold" style={{ color: '#0369A1' }}>Nombre del dispositivo</p>
              </div>
              <p className="text-xs text-center" style={{ color: '#64748B' }}>
                Pon un nombre identificativo (ej: "Móvil Julio", "Tablet Recepción").
              </p>
              <div>
                <input
                  type="text"
                  value={pairingDeviceName}
                  onChange={(e) => setPairingDeviceName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleGeneratePairingCode()}
                  placeholder="Nombre del dispositivo"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none"
                  style={inputStyle}
                  autoFocus
                />
              </div>
              {errBox}
              <div className="flex gap-3">
                <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                <button onClick={handleGeneratePairingCode} disabled={!pairingDeviceName.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0369A1' }}>
                  <KeyRound size={13} />
                  Generar código
                </button>
              </div>
            </>
          )}

          {step === 'pair_device' && (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                <Tablet size={14} style={{ color: '#0369A1' }} />
                <p className="text-xs font-semibold" style={{ color: '#0369A1' }}>Registro de dispositivo</p>
              </div>

              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F1F5F9' }}>
                <Tablet size={13} style={{ color: '#64748B' }} />
                <p className="text-xs font-semibold" style={{ color: '#475569' }}>{pairingDeviceName}</p>
              </div>

              {!pairingSent ? (
                <>
                  <div className="text-center py-4 rounded-xl" style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1' }}>
                    <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3" style={{ backgroundColor: '#E0F2FE' }}>
                      <KeyRound size={28} style={{ color: '#0369A1' }} />
                    </div>
                    <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: '#64748B' }}>Tu código de emparejamiento</p>
                    <p className="font-mono font-bold text-3xl tracking-widest" style={{ color: '#0F172A' }}>{pairingCode}</p>
                    <div className="flex items-center justify-center gap-1.5 mt-3">
                      <Timer size={13} style={{ color: pairingTimer <= 60 ? '#DC2626' : '#64748B' }} />
                      <p className="text-xs font-medium" style={{ color: pairingTimer <= 60 ? '#DC2626' : '#64748B' }}>
                        {Math.floor(pairingTimer / 60)}:{String(pairingTimer % 60).padStart(2, '0')} restantes
                      </p>
                    </div>
                    {pairingTimer === 0 && (
                      <p className="text-xs mt-2" style={{ color: '#DC2626' }}>El código ha expirado. Vuelve atrás y genera uno nuevo.</p>
                    )}
                  </div>
                  <p className="text-xs text-center" style={{ color: '#64748B' }}>
                    Comparte este código con el administrador. Tras generar el código de confirmación, introdúcelo aquí.
                  </p>
                  {errBox}
                  <div className="flex gap-3">
                    <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                    <button onClick={handleSendPairingRequest} disabled={loading || pairingTimer === 0} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0369A1' }}>
                      {loading ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />}
                      Enviar solicitud
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center py-3 rounded-xl" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                    <CheckCircle2 size={24} className="mx-auto mb-2" style={{ color: '#16A34A' }} />
                    <p className="text-sm font-semibold" style={{ color: '#15803D' }}>Solicitud enviada</p>
                    <p className="text-xs mt-1" style={{ color: '#64748B' }}>Tu código: <span className="font-mono font-bold" style={{ color: '#92400E' }}>{pairingCode}</span></p>
                    <div className="flex items-center justify-center gap-1.5 mt-2">
                      <Timer size={13} style={{ color: pairingTimer <= 60 ? '#DC2626' : '#64748B' }} />
                      <p className="text-xs" style={{ color: pairingTimer <= 60 ? '#DC2626' : '#64748B' }}>
                        {Math.floor(pairingTimer / 60)}:{String(pairingTimer % 60).padStart(2, '0')} restantes
                      </p>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Código de confirmación</label>
                    <input
                      type="text"
                      value={confirmCodeInput}
                      onChange={(e) => setConfirmCodeInput(e.target.value.slice(0, 8))}
                      onKeyDown={(e) => e.key === 'Enter' && handleConfirmPairing()}
                      placeholder="········"
                      maxLength={8}
                      className="w-full px-4 py-2.5 rounded-xl text-sm outline-none text-center font-mono font-bold tracking-widest"
                      style={{ ...inputStyle, fontSize: '18px' }}
                    />
                    <p className="text-xs mt-1.5" style={{ color: '#94A3B8' }}>Pide al administrador el código de confirmación generado en Solicitudes.</p>
                  </div>
                  {errBox}
                  <div className="flex gap-3">
                    <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                    <button onClick={handleConfirmPairing} disabled={loading || !confirmCodeInput.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#16A34A' }}>
                      {loading && <RefreshCw size={13} className="animate-spin" />}
                      Confirmar
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {step === 'vehiculo_plate' && (
            <>
              <div className="flex flex-col items-center py-4 rounded-xl" style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1' }}>
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3" style={{ backgroundColor: '#F1F5F9' }}>
                  <QrCode size={28} style={{ color: '#94A3B8' }} />
                </div>
                <p className="text-sm font-medium" style={{ color: '#1E293B' }}>Introduce o selecciona la matrícula</p>
              </div>
              <div className="relative">
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Matrícula</label>
                <input
                  type="text"
                  value={plate}
                  onChange={(e) => { const v = e.target.value.toUpperCase(); setPlate(v); setPlateDropdownOpen(true); searchPlates(v, setPlateOptions); }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearchPlate()}
                  onFocus={() => { if (plate) { setPlateDropdownOpen(true); searchPlates(plate, setPlateOptions); } }}
                  placeholder="1234-ABC"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none text-center font-mono font-bold tracking-widest"
                  style={{ ...inputStyle, fontSize: '16px' }}
                />
                {plateDropdownOpen && plateOptions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 rounded-xl overflow-hidden shadow-lg" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                    {plateOptions.map((opt) => (
                      <button
                        key={opt.matricula}
                        onClick={() => { setPlate(opt.matricula); setPlateOptions([]); setPlateDropdownOpen(false); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                      >
                        <Car size={14} style={{ color: '#94A3B8', flexShrink: 0 }} />
                        <span className="font-mono font-bold text-sm" style={{ color: '#1E293B' }}>{opt.matricula}</span>
                        <span className="text-xs ml-auto" style={{ color: '#94A3B8' }}>{opt.marca} {opt.modelo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {errBox}
              <div className="flex gap-3">
                <button onClick={() => { setStep('menu'); setError(''); setPlateOptions([]); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                <button onClick={handleSearchPlate} disabled={loading || !plate.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0F172A' }}>
                  {loading && <RefreshCw size={13} className="animate-spin" />}
                  Buscar
                </button>
              </div>
            </>
          )}

          {step === 'vehiculo_action' && vehicle && (
            <>
              <div className="flex items-center gap-3 px-4 py-3 rounded-xl" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <Car size={16} style={{ color: '#64748B' }} />
                <div>
                  <p className="text-sm font-semibold" style={{ color: '#1E293B' }}>{vehicle.matricula}</p>
                  <p className="text-xs" style={{ color: '#64748B' }}>{vehicle.marca} {vehicle.modelo} — {usuarioPin?.nombre}</p>
                </div>
                <button onClick={() => { setStep('vehiculo_plate'); setError(''); setVehicle(null); setKm(''); }} className="ml-auto text-xs cursor-pointer" style={{ color: '#94A3B8' }}>Cambiar</button>
              </div>

              {vehicleStatus === 'en_uso_otro' ? (
                <div className="rounded-xl p-4" style={{ backgroundColor: '#FEF2F2', border: '1.5px solid #FECACA' }}>
                  <div className="flex items-start gap-2">
                    <AlertCircle size={18} style={{ color: '#DC2626', flexShrink: 0, marginTop: 1 }} />
                    <div>
                      <p className="text-sm font-semibold" style={{ color: '#B91C1C' }}>Vehículo en uso por otro empleado</p>
                      <p className="text-xs mt-1" style={{ color: '#DC2626' }}>Asignado a: <strong>{vehicle.current_user_nombre ?? 'desconocido'}</strong></p>
                      <p className="text-xs mt-2" style={{ color: '#7F1D1D' }}>Contacta con RRHH o Informática para liberar el vehículo.</p>
                    </div>
                  </div>
                  <button onClick={() => { setStep('menu'); setError(''); }} className="mt-3 w-full py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Volver al menú</button>
                </div>
              ) : (
                <>
                  {vehicleStatus === 'libre' ? (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: '#16A34A' }} />
                      <p className="text-xs font-medium" style={{ color: '#15803D' }}>Vehículo libre — introduce los km actuales para empezar</p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: '#2563EB' }} />
                      <p className="text-xs font-medium" style={{ color: '#1D4ED8' }}>En uso por ti — introduce los km finales para terminar</p>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
                      {vehicleStatus === 'libre' ? 'Kilómetros actuales' : 'Kilómetros finales'}
                    </label>
                    <input type="number" value={km} onChange={(e) => setKm(e.target.value)} placeholder={String(vehicle.kilometros_actuales ?? 0)} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none" style={inputStyle} />
                  </div>
                  {vehicleStatus === 'libre' && (
                    <div>
                      <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Número de personas</label>
                      <input type="number" min="1" max="9" value={numeroPersonas} onChange={(e) => setNumeroPersonas(e.target.value)} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none" style={inputStyle} />
                    </div>
                  )}
                  {vehicleStatus === 'libre' && (
                    <div>
                      <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Motivo del uso</label>
                      <textarea value={motivoUso} onChange={(e) => setMotivoUso(e.target.value)} placeholder="Ej: Salida de usuarios a la playa..." rows={2} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
                    </div>
                  )}
                  {errBox}
                  <div className="flex gap-3">
                    <button onClick={() => { setStep('vehiculo_plate'); setError(''); setKm(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                    {vehicleStatus === 'libre' ? (
                      <button onClick={handleVehicleStart} disabled={loading || !km} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#16A34A' }}>
                        {loading && <RefreshCw size={13} className="animate-spin" />}
                        Empezar uso
                      </button>
                    ) : (
                      <button onClick={handleVehicleFinish} disabled={loading || !km} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#2563EB' }}>
                        {loading && <RefreshCw size={13} className="animate-spin" />}
                        Terminar uso
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {step === 'incidencia_vehiculo' && (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FFF7ED', border: '1px solid #FED7AA' }}>
                <Wrench size={14} style={{ color: '#EA580C' }} />
                <p className="text-xs font-semibold" style={{ color: '#EA580C' }}>Incidencia de vehículo</p>
              </div>
              <div className="relative">
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Matrícula</label>
                <input
                  type="text"
                  value={incidentVehiclePlate || vehicle?.matricula || ''}
                  onChange={(e) => { const v = e.target.value.toUpperCase(); setIncidentVehiclePlate(v); setIncidentPlateDropdownOpen(true); searchPlates(v, setIncidentPlateOptions); }}
                  onFocus={() => { const v = incidentVehiclePlate || vehicle?.matricula || ''; if (v) { setIncidentPlateDropdownOpen(true); searchPlates(v, setIncidentPlateOptions); } }}
                  placeholder="1234-ABC"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none font-mono font-bold tracking-widest"
                  style={inputStyle}
                />
                {incidentPlateDropdownOpen && incidentPlateOptions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 rounded-xl overflow-hidden shadow-lg" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                    {incidentPlateOptions.map((opt) => (
                      <button
                        key={opt.matricula}
                        onClick={() => { setIncidentVehiclePlate(opt.matricula); setIncidentPlateOptions([]); setIncidentPlateDropdownOpen(false); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                      >
                        <Car size={14} style={{ color: '#94A3B8', flexShrink: 0 }} />
                        <span className="font-mono font-bold text-sm" style={{ color: '#1E293B' }}>{opt.matricula}</span>
                        <span className="text-xs ml-auto" style={{ color: '#94A3B8' }}>{opt.marca} {opt.modelo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Título de la incidencia</label>
                <input type="text" value={incidentTitle} onChange={(e) => setIncidentTitle(e.target.value)} placeholder="Ej: Luz de motor encendida" className="w-full px-4 py-2.5 rounded-xl text-sm outline-none" style={inputStyle} />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Descripción</label>
                <textarea value={incidentDescription} onChange={(e) => setIncidentDescription(e.target.value)} placeholder="Describe el problema..." rows={3} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Fotos (opcional)</label>
                <label
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl cursor-pointer"
                  style={{
                    backgroundColor: incidentPhotos.length >= 5 ? '#F1F5F9' : '#F1F5F9',
                    border: '1.5px dashed #CBD5E1',
                    opacity: incidentPhotos.length >= 5 ? 0.5 : 1,
                    pointerEvents: incidentPhotos.length >= 5 ? 'none' : 'auto',
                  }}
                >
                  <Camera size={16} style={{ color: '#94A3B8' }} />
                  <span className="text-sm" style={{ color: '#64748B' }}>
                    {incidentPhotos.length >= 5 ? 'Máximo 5 fotos alcanzado' : `Añadir fotos (${incidentPhotos.length}/5)`}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const nuevas = Array.from(e.target.files ?? []);
                      setIncidentPhotos((prev) => [...prev, ...nuevas].slice(0, 5));
                    }}
                  />
                </label>
                {incidentPhotos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {incidentPhotos.map((f, i) => (
                      <div key={i} className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs" style={{ backgroundColor: '#EFF6FF', color: '#1D4ED8' }}>
                        <span>{f.name}</span>
                        <button onClick={() => setIncidentPhotos((prev) => prev.filter((_, j) => j !== i))} className="cursor-pointer"><Trash2 size={11} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {errBox}
              <div className="flex gap-3">
                <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                <button onClick={handleVehicleIncident} disabled={loading || !incidentTitle.trim() || !incidentDescription.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#EA580C' }}>
                  {loading && <RefreshCw size={13} className="animate-spin" />}
                  Enviar incidencia
                </button>
              </div>
            </>
          )}

          {step === 'reserva_vehiculo' && (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                <Calendar size={14} style={{ color: '#0369A1' }} />
                <p className="text-xs font-semibold" style={{ color: '#0369A1' }}>Reserva de vehículo</p>
              </div>

              {/* Plate searcher */}
              <div className="relative">
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Matrícula</label>
                <input
                  type="text"
                  value={reservaPlate}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setReservaPlate(v);
                    setReservaPlateDropdownOpen(true);
                    if (v.trim()) {
                      supabase.from('vehicles').select('id,matricula,marca,modelo').ilike('matricula', `%${v.trim()}%`).limit(6)
                        .then(({ data }) => setReservaPlateOptions((data ?? []) as any[]));
                    } else { setReservaPlateOptions([]); }
                  }}
                  onFocus={() => { if (reservaPlate) { setReservaPlateDropdownOpen(true); } }}
                  placeholder="1234-ABC"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none text-center font-mono font-bold tracking-widest"
                  style={{ ...inputStyle, fontSize: '16px' }}
                />
                {reservaPlateDropdownOpen && reservaPlateOptions.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 rounded-xl overflow-hidden shadow-lg" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                    {reservaPlateOptions.map((opt) => (
                      <button key={opt.id} onClick={() => { setReservaPlate(opt.matricula); setReservaVehicleId(opt.id); setReservaPlateOptions([]); setReservaPlateDropdownOpen(false); }} className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer text-left">
                        <Car size={14} style={{ color: '#94A3B8', flexShrink: 0 }} />
                        <span className="font-mono font-bold text-sm" style={{ color: '#1E293B' }}>{opt.matricula}</span>
                        <span className="text-xs ml-auto" style={{ color: '#94A3B8' }}>{opt.marca} {opt.modelo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Custom calendar */}
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Fecha</label>
                <div className="rounded-xl p-3" style={{ ...inputStyle, padding: '12px' }}>
                  <div className="flex items-center justify-between mb-2">
                    <button onClick={() => { const m = new Date(reservaCalMonth); m.setMonth(m.getMonth() - 1); setReservaCalMonth(m); }} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: '#F1F5F9' }}><ChevronLeft size={14} style={{ color: '#475569' }} /></button>
                    <span className="text-xs font-semibold" style={{ color: '#1E293B' }}>{reservaCalMonth.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</span>
                    <button onClick={() => { const m = new Date(reservaCalMonth); m.setMonth(m.getMonth() + 1); setReservaCalMonth(m); }} className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer" style={{ backgroundColor: '#F1F5F9' }}><ChevronLeft size={14} style={{ color: '#475569', transform: 'rotate(180deg)' }} /></button>
                  </div>
                  <div className="grid grid-cols-7 gap-1 mb-1">
                    {['L','M','X','J','V','S','D'].map((d) => (
                      <div key={d} className="text-center text-[10px] font-semibold" style={{ color: '#94A3B8' }}>{d}</div>
                    ))}
                  </div>
                  {reservaAvailLoading && (
                    <div className="flex items-center justify-center py-3"><RefreshCw size={14} className="animate-spin" style={{ color: '#94A3B8' }} /></div>
                  )}
                  {!reservaAvailLoading && (() => {
                    const year = reservaCalMonth.getFullYear();
                    const month = reservaCalMonth.getMonth();
                    const firstDay = new Date(year, month, 1);
                    const startWeekday = (firstDay.getDay() + 6) % 7;
                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                    const cells: (number | null)[] = [];
                    for (let i = 0; i < startWeekday; i++) cells.push(null);
                    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    return (
                      <div className="grid grid-cols-7 gap-1">
                        {cells.map((day, i) => {
                          if (day === null) return <div key={i} />;
                          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                          const avail = reservaAvail[dateStr];
                          const isFull = avail?.is_full;
                          const isSelected = reservaDate === dateStr;
                          const dateObj = new Date(year, month, day);
                          const isPast = dateObj < today;
                          let bg = '#F8FAFC'; let color = '#1E293B'; let border = '1px solid #E2E8F0';
                          if (isPast) { color = '#CBD5E1'; }
                          if (isFull) { bg = '#F1F5F9'; color = '#94A3B8'; }
                          else if (avail && (avail.turno_1 || avail.turno_2) && !isFull) { bg = '#FEF3C7'; color = '#92400E'; }
                          else if (!isFull && !isPast) { bg = '#F0FDF4'; color = '#15803D'; }
                          if (isSelected) { bg = '#0369A1'; color = '#fff'; border = '2px solid #0369A1'; }
                          return (
                            <button key={i} disabled={isFull || isPast} onClick={() => setReservaDate(dateStr)} className="aspect-square rounded-lg text-[11px] font-semibold cursor-pointer transition-all disabled:cursor-not-allowed flex items-center justify-center" style={{ backgroundColor: bg, color, border }}>
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <div className="flex items-center gap-3 mt-2 flex-wrap">
                    <div className="flex items-center gap-1"><div className="w-3 h-3 rounded" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }} /><span className="text-[10px]" style={{ color: '#64748B' }}>Libre</span></div>
                    <div className="flex items-center gap-1"><div className="w-3 h-3 rounded" style={{ backgroundColor: '#FEF3C7', border: '1px solid #FDE68A' }} /><span className="text-[10px]" style={{ color: '#64748B' }}>1 turno</span></div>
                    <div className="flex items-center gap-1"><div className="w-3 h-3 rounded" style={{ backgroundColor: '#F1F5F9', border: '1px solid #E2E8F0' }} /><span className="text-[10px]" style={{ color: '#64748B' }}>Completo</span></div>
                  </div>
                </div>
              </div>

              {/* Shift selector */}
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Turno</label>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setReservaShift('turno_1')} disabled={reservaDate ? !!reservaAvail[reservaDate]?.turno_1 : false} className="py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed" style={{ backgroundColor: reservaShift === 'turno_1' ? '#0369A1' : '#F8FAFC', color: reservaShift === 'turno_1' ? '#fff' : '#64748B', border: `1.5px solid ${reservaShift === 'turno_1' ? '#0369A1' : '#E2E8F0'}` }}>
                    Turno 1<br/>07:00–15:00
                  </button>
                  <button onClick={() => setReservaShift('turno_2')} disabled={reservaDate ? !!reservaAvail[reservaDate]?.turno_2 : false} className="py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed" style={{ backgroundColor: reservaShift === 'turno_2' ? '#0369A1' : '#F8FAFC', color: reservaShift === 'turno_2' ? '#fff' : '#64748B', border: `1.5px solid ${reservaShift === 'turno_2' ? '#0369A1' : '#E2E8F0'}` }}>
                    Turno 2<br/>15:01–23:59
                  </button>
                </div>
              </div>

              {/* Extraordinary toggle */}
              <button onClick={() => setReservaExtraordinary((v) => !v)} className="w-full flex items-center justify-between px-4 py-3 rounded-xl cursor-pointer transition-all" style={{ backgroundColor: reservaExtraordinary ? '#EFF6FF' : '#F8FAFC', border: `1.5px solid ${reservaExtraordinary ? '#2563EB' : '#E2E8F0'}` }}>
                <div className="text-left">
                  <p className="text-sm font-semibold" style={{ color: reservaExtraordinary ? '#2563EB' : '#1E293B' }}>Extraoficial</p>
                  <p className="text-xs" style={{ color: '#94A3B8' }}>Marca el tipo de uso como no oficial</p>
                </div>
                {reservaExtraordinary
                  ? <ToggleRight size={28} style={{ color: '#2563EB' }} />
                  : <ToggleLeft size={28} style={{ color: '#CBD5E1' }} />}
              </button>

              {/* Motivo de reserva */}
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Motivo de reserva</label>
                <textarea value={reservaMotivo} onChange={(e) => setReservaMotivo(e.target.value)} placeholder="Ej: Traslado de usuarios, compra de materiales..." rows={2} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
              </div>

              {errBox}
              <div className="flex gap-3">
                <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                <button onClick={async () => {
                  if (!reservaVehicleId) { setError('Selecciona un vehículo de la lista'); return; }
                  if (!reservaDate) { setError('Selecciona una fecha'); return; }
                  if (!reservaMotivo.trim()) { setError('Indica el motivo de la reserva'); return; }
                  setError(''); setLoading(true);
                  try {
                    const { data: rpcData, error: rpcErr } = await supabase.rpc('create_vehicle_reservation_from_pin', {
                      p_pin: usuarioPin.pin,
                      p_vehicle_id: reservaVehicleId,
                      p_date: reservaDate,
                      p_shift: reservaShift,
                      p_is_extraordinary: reservaExtraordinary,
                      p_is_forced: false,
                      p_nota: reservaMotivo.trim(),
                    });
                    if (rpcErr) throw new Error(rpcErr.message);
                    const result = Array.isArray(rpcData) ? rpcData[0] : rpcData;
                    if (!result?.success) throw new Error(result?.error_msg ?? 'Error al crear la reserva');
                    setDoneMsg(`Reserva confirmada — ${reservaPlate} · ${reservaDate} · ${reservaShift === 'turno_1' ? 'Turno 1' : 'Turno 2'}`);
                    setDoneColor('#0369A1');
                    setStep('done');
                  } catch (e: any) { setError(e.message ?? 'Error al crear la reserva'); }
                  finally { setLoading(false); }
                }} disabled={loading || !reservaVehicleId || !reservaDate || !reservaMotivo.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#0369A1' }}>
                  {loading && <RefreshCw size={13} className="animate-spin" />}
                  Confirmar reserva
                </button>
              </div>
            </>
          )}

          {step === 'fichaje_form' && (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#F5F3FF', border: '1px solid #DDD6FE' }}>
                <AlertCircle size={14} style={{ color: '#7C3AED' }} />
                <p className="text-xs font-semibold" style={{ color: '#7C3AED' }}>Incidencia de fichaje</p>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>Describe la incidencia</label>
                <textarea value={fichajeNota} onChange={(e) => setFichajeNota(e.target.value)} placeholder="Ej: Olvidé fichar la entrada a las 8:00..." rows={4} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
              </div>
              {errBox}
              <div className="flex gap-3">
                <button onClick={() => { setStep('menu'); setError(''); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F8FAFC', color: '#64748B', border: '1px solid #E2E8F0' }}>Atrás</button>
                <button onClick={handleFichajeIncident} disabled={loading || !fichajeNota.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: '#7C3AED' }}>
                  {loading && <RefreshCw size={13} className="animate-spin" />}
                  Guardar incidencia
                </button>
              </div>
            </>
          )}

        </div>
      </div>
    </div>
  );
}


type AppView = 'login' | 'admin' | 'rrhh' | 'prevencion' | 'dashboard' | 'supervisor' | 'coordinador' | 'administracion' | 'calidad' | 'formacion' | 'rrhh_gerontalia' | 'supervisor_gerontalia' | 'crm' | 'crm_residencias' | 'mantenimiento';

interface SessionState {
  email: string;
  role: UserRole;
  roles: UserRole[];
  societyId: string | null;
  view: AppView;
  activeSocietyId: string | null;
  canResidencias: boolean;
}

export default function LoginPage() {
  const [selectedId, setSelectedId] = useState<string>('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState<string>('');
  const [bgImage, setBgImage] = useState<string>('/foto1_(2).png');
  const [societies, setSocieties] = useState<SocietyTheme[]>(staticSocieties);
  const [impersonating, setImpersonating] = useState<{ nombre: string; email: string; userId: string } | null>(null);
  const [latestVersion, setLatestVersion] = useState(APP_VERSION);


  useEffect(() => {
    fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((response) => response.ok ? response.json() as Promise<{ version?: unknown }> : null)
      .then((data) => {
        if (typeof data?.version === 'string' && data.version.startsWith('v')) {
          const remoteVersion = data.version;
          setLatestVersion(remoteVersion);
          if (isVersionNewer(remoteVersion, APP_VERSION)) {
            // One-shot per session (per target version) so the reload cannot loop
            const flagKey = `cache_bust_${remoteVersion}`;
            let alreadyDone = false;
            try { alreadyDone = sessionStorage.getItem(flagKey) === '1'; } catch { /* storage blocked */ }
            if (!alreadyDone) {
              try { sessionStorage.setItem(flagKey, '1'); } catch { /* storage blocked */ }
              void (async () => {
                try {
                  if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(keys.map((k) => caches.delete(k)));
                  }
                  if (navigator.serviceWorker?.getRegistrations) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map((r) => r.unregister()));
                  }
                } catch { /* best-effort cleanup */ }
                try { localStorage.removeItem('app_version'); } catch { /* storage blocked */ }
                window.location.reload();
              })();
            }
          }
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    supabase
      .from('ui_settings')
      .select('key, value')
      .then(({ data }) => {
        if (!data) return;
        const bg = data.find((r) => r.key === 'login_background');
        if (bg?.value) setBgImage(bg.value);

        const colorOverrides: Record<string, { primary: string; gradientFrom: string; gradientTo: string }> = {};
        for (const row of data) {
          const m = row.key.match(/^society_color_(.+)$/);
          if (m) {
            try { colorOverrides[m[1]] = JSON.parse(row.value); } catch { /* skip */ }
          }
        }
        if (Object.keys(colorOverrides).length > 0) {
          setSocieties(staticSocieties.map((s) => {
            const c = colorOverrides[s.id];
            if (!c) return s;
            return { ...s, primary: c.primary, primaryDark: c.gradientTo, gradientFrom: c.gradientFrom, gradientTo: c.gradientTo };
          }));
        }
      });
  }, []);

  // Detect password reset token in URL (?reset_token=...&email=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('reset_token');
    const emailParam = params.get('email');
    if (token && emailParam) {
      setResetToken(token);
      setResetEmail(emailParam);
      // Clean the URL
      const url = new URL(window.location.href);
      url.searchParams.delete('reset_token');
      url.searchParams.delete('email');
      window.history.replaceState({}, document.title, url.toString());
    }
  }, []);

  const selected = societies.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedId) {
      setIsTransitioning(true);
      const timer = setTimeout(() => setIsTransitioning(false), 600);
      return () => clearTimeout(timer);
    }
  }, [selectedId]);

  // 15-minute inactivity timeout — resets on any user interaction
  useEffect(() => {
    if (!session) return;
    const TIMEOUT_MS = 15 * 60 * 1000;
    let timer = setTimeout(handleLogout, TIMEOUT_MS);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(handleLogout, TIMEOUT_MS);
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogin = async () => {
    setLoginError('');
    setLoginLoading(true);
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

      // Step 1: Verify credentials via edge function
      let resp: Response;
      try {
        resp = await fetch(`${supabaseUrl}/functions/v1/admin-login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${anonKey}`,
            'Apikey': anonKey,
          },
          body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
        });
      } catch (fetchErr) {
        const errMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
        console.error('Login fetch error:', errMsg);
        setLoginError('Error de conexión. Verifica tu conexión de red.');
        return;
      }

      let body: Record<string, unknown> = {};
      try {
        body = await resp.json();
      } catch (jsonErr) {
        console.error('Invalid JSON response from login:', jsonErr);
        setLoginError('Error del servidor. Intenta de nuevo.');
        return;
      }

      if (!resp.ok) {
        const errorMsg = typeof body.error === 'string' ? body.error : 'Credenciales incorrectas';
        console.error('Login error:', errorMsg);
        setLoginError(errorMsg);
        return;
      }

      // Step 2: Validate response contains required tokens
      if (!body.access_token || !body.refresh_token) {
        console.error('Missing tokens in login response:', body);
        setLoginError('Error al crear sesión. Intenta de nuevo.');
        return;
      }

      // Step 3: Establish Supabase session
      try {
        await supabase.auth.setSession({
          access_token: body.access_token as string,
          refresh_token: body.refresh_token as string,
        });
        // Log the access — this is the reliable path since the session is fully established
        try {
          const ua = navigator.userAgent;
          const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
          const tablet = /iPad|Android(?!.*Mobile)/i.test(ua);
          const type = tablet ? 'Tablet' : mobile ? 'Móvil' : 'Escritorio';
          const browser = /Edg/i.test(ua) ? 'Edge' : /Chrome/i.test(ua) ? 'Chrome' : /Firefox/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Navegador';
          const os = /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : /Android/i.test(ua) ? 'Android' : /iOS|iPhone|iPad/i.test(ua) ? 'iOS' : /Linux/i.test(ua) ? 'Linux' : 'Sistema';
          await supabase.rpc('log_access', {
            p_ip_address: null,
            p_device_info: `${type} · ${browser} · ${os}`,
            p_user_agent: ua,
            p_session_id: (body.access_token as string).slice(0, 16),
          });
        } catch (e) {
          console.warn('log_access failed after login:', e);
        }
      } catch (sessionErr) {
        const errMsg = sessionErr instanceof Error ? sessionErr.message : String(sessionErr);
        console.error('Session setup error:', errMsg);
        setLoginError('Error al iniciar sesión. Intenta de nuevo.');
        return;
      }

      // Step 4: Load profile with error handling
      let resolvedEmail: string = email.trim().toLowerCase();
      let resolvedRole: UserRole = 'employee';
      let resolvedRoles: UserRole[] = ['employee'];
      let resolvedSocietyId: string | null = null;

      try {
        const profile = body.profile as Record<string, unknown> | undefined;
        if (profile) {
          resolvedEmail = (profile.email as string) ?? resolvedEmail;
          resolvedRole = (profile.role as UserRole) ?? 'employee';
          const profileRoles = profile.roles as unknown[] | undefined;
          if (profileRoles && Array.isArray(profileRoles) && profileRoles.length > 0) {
            resolvedRoles = profileRoles.filter((r) => r) as UserRole[];
            if (!resolvedRoles.includes('employee')) resolvedRoles.push('employee');
          } else {
            resolvedRoles = [resolvedRole];
            if (!resolvedRoles.includes('employee')) resolvedRoles.push('employee');
          }
          const societies = profile.societies as unknown[];
          resolvedSocietyId = (societies && societies.length > 0) ? String(societies[0]) : null;
        }
      } catch (profileErr) {
        console.error('Profile parsing error:', profileErr);
        console.warn('Proceeding with default employee role');
      }

      // Step 5: For employees, look up their assigned society from the empleados table
      if (resolvedRoles.length === 1 && resolvedRoles[0] === 'employee') {
        try {
          const { data: emp } = await supabase
            .from('empleados')
            .select('id_sociedad')
            .eq('email', resolvedEmail)
            .maybeSingle();
          if (emp?.id_sociedad) {
            resolvedSocietyId = emp.id_sociedad;
          }
        } catch { /* fallback to profile society */ }
      }

      // Step 5.5: CRM-Residencias solo para quien tenga el centro Residencia
      // Tacoronte asignado o el perfil activado a mano (Admin/RRHH siempre)
      const RESIDENCIAS_CENTRO_ID = '4209d3cb-e503-4865-9ed5-5452d73e273c';
      let canResidencias = resolvedRoles.some((r) => r === 'admin' || r === 'rrhh' || r === 'rrhh_gerontalia' || r === 'crm_residencias');
      if (!canResidencias) {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.id) {
            const { data: centrosUsuario } = await supabase
              .from('crm_usuario_centros')
              .select('centro_id')
              .eq('user_id', user.id);
            canResidencias = (centrosUsuario ?? []).some((c) => c.centro_id === RESIDENCIAS_CENTRO_ID);
          }
        } catch (centrosErr) {
          console.warn('No se pudieron comprobar los centros del usuario:', centrosErr);
        }
      }

      // Step 6: Determine view — pick the first non-employee role for initial panel
      const GERONTALIA_ID = '6632d8d1-c4e7-4540-aab7-515b9d7913f7';
      let initialView: AppView = 'dashboard';
      const firstStaffRole = resolvedRoles.find((r) => r !== 'employee') ?? null;
      if (firstStaffRole === 'admin' || firstStaffRole === 'administrador_gerontalia') {
        initialView = 'admin';
      } else if (firstStaffRole === 'rrhh' || firstStaffRole === 'rrhh_gerontalia') {
        initialView = 'rrhh';
      } else if (firstStaffRole === 'prevencion' || firstStaffRole === 'prevencion_gerontalia') {
        initialView = 'prevencion';
      } else if (firstStaffRole === 'supervisor' || firstStaffRole === 'supervisor_gerontalia') {
        initialView = 'supervisor';
      } else if (firstStaffRole === 'coordinador') {
        initialView = 'coordinador';
      } else if (firstStaffRole === 'administracion') {
        initialView = 'administracion';
      } else if (firstStaffRole === 'calidad') {
        initialView = 'calidad';
      } else if (firstStaffRole === 'formacion') {
        initialView = 'formacion';
      } else if (firstStaffRole === 'crm') {
        initialView = 'crm';
      } else if (firstStaffRole === 'crm_residencias') {
        initialView = 'crm_residencias';
      } else if (firstStaffRole === 'mantenimiento') {
        initialView = 'mantenimiento';
      } else {
        if (resolvedSocietyId) setSelectedId(resolvedSocietyId);
      }

      // For Gerontalia-scoped roles, lock the society to Gerontalia
      const hasGerontaliaRole = resolvedRoles.some((r) =>
        r === 'rrhh_gerontalia' || r === 'administrador_gerontalia' || r === 'supervisor_gerontalia' || r === 'prevencion_gerontalia'
      );
      if (hasGerontaliaRole) {
        resolvedSocietyId = GERONTALIA_ID;
      }

      setSession({
        email: resolvedEmail,
        role: resolvedRole,
        roles: resolvedRoles,
        societyId: resolvedSocietyId,
        view: initialView,
        activeSocietyId: resolvedSocietyId,
        canResidencias,
      });

    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('Unexpected login error:', errMsg, err);
      setLoginError('Error inesperado. Intenta de nuevo.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    supabase.auth.signOut();
    setSession(null);
    setSelectedId('');
    setEmail('');
    setPassword('');
    setLoginError('');
  };

  const handleNavigate = (view: AppView, societyId?: string) => {
    if (!session) return;
    if (view === 'society' as string && societyId) {
      setSelectedId(societyId);
      setSession({ ...session, view: 'dashboard', activeSocietyId: societyId });
    } else if (view === 'dashboard') {
      // Go to employee self-service panel
      const firstSociety = societies[0];
      if (firstSociety) setSelectedId(firstSociety.id);
      setSession({ ...session, view: 'dashboard', activeSocietyId: session.activeSocietyId ?? societies[0]?.id ?? null });
    } else {
      setSession({ ...session, view });
    }
  };

  const handleImpersonate = async (userId: string, societyId: string | null) => {
    if (!session) return;
    const { data: targetProfile } = await supabase
      .from('user_profiles')
      .select('nombre, email, societies')
      .eq('id', userId)
      .maybeSingle();
    if (!targetProfile) return;
    const resolvedSociety = societyId ?? targetProfile.societies?.[0] ?? societies[0]?.id ?? null;
    setImpersonating({ nombre: targetProfile.nombre, email: targetProfile.email ?? '', userId });
    setSession({ ...session, view: 'dashboard', activeSocietyId: resolvedSociety });
    if (resolvedSociety) setSelectedId(resolvedSociety);
  };

  const handleStopImpersonating = () => {
    if (!session) return;
    setImpersonating(null);
    setSession({ ...session, view: 'admin' });
  };

  // Route to the right panel
  if (session) {
    const GERONTALIA_ID = '6632d8d1-c4e7-4540-aab7-515b9d7913f7';
    const sessionRoles = session.roles ?? [session.role];
    const isGerontaliaScoped = sessionRoles.some((r) => r === 'rrhh_gerontalia' || r === 'administrador_gerontalia' || r === 'supervisor_gerontalia' || r === 'prevencion_gerontalia');
    const lockedSocietyId = isGerontaliaScoped ? GERONTALIA_ID : undefined;

    if (session.view === 'admin') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <AdminPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigate={handleNavigate as (view: 'admin' | 'rrhh' | 'society' | 'dashboard', societyId?: string) => void}
              onImpersonate={handleImpersonate}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    const profileOptions: ProfileOption[] = [];
    if (sessionRoles.includes('admin')) profileOptions.push({ label: 'Admin', view: 'admin', icon: ShieldCheck, color: '#EF4444' });
    if (sessionRoles.includes('rrhh') || sessionRoles.includes('rrhh_gerontalia')) profileOptions.push({ label: 'RRHH', view: 'rrhh', icon: Users, color: '#0369A1' });
    if (sessionRoles.includes('prevencion') || sessionRoles.includes('prevencion_gerontalia')) profileOptions.push({ label: 'Prevencion', view: 'prevencion', icon: ShieldCheck, color: '#059669' });
    if (sessionRoles.includes('supervisor') || sessionRoles.includes('supervisor_gerontalia')) profileOptions.push({ label: 'Supervisor', view: 'supervisor', icon: UserCog, color: '#7C3AED' });
    if (sessionRoles.includes('coordinador') || sessionRoles.includes('coordinador_gerontalia')) profileOptions.push({ label: 'Coordinador', view: 'coordinador', icon: ClipboardCheck, color: '#0F766E' });
    if (sessionRoles.includes('administracion')) profileOptions.push({ label: 'Administracion', view: 'administracion', icon: Building2, color: '#2563EB' });
    if (sessionRoles.includes('calidad')) profileOptions.push({ label: 'Protocolos', view: 'calidad', icon: CheckCircle2, color: '#0369A1' });
    if (sessionRoles.includes('formacion')) profileOptions.push({ label: 'Formacion', view: 'formacion', icon: ClipboardCheck, color: '#0D9488' });
    profileOptions.push({ label: 'CRM', view: 'crm', icon: Users, color: '#0369A1' });
    if (session.canResidencias) profileOptions.push({ label: 'CRM-Residencias', view: 'crm_residencias', icon: Building2, color: '#047857' });
    if (sessionRoles.includes('mantenimiento')) profileOptions.push({ label: 'Mantenimiento', view: 'mantenimiento', icon: Wrench, color: '#EA580C' });
    profileOptions.push({ label: 'Empleado', view: 'dashboard', icon: Users, color: '#16A34A' });

    if (session.view === 'prevencion') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <PrevencionPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'rrhh' || session.view === 'rrhh_gerontalia') {
      const isGerontaliaRole = sessionRoles.includes('rrhh_gerontalia');
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <RRHHPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateAdmin={sessionRoles.includes('admin') ? () => handleNavigate('admin') : undefined}
              isAdmin={sessionRoles.includes('admin')}
              isSupervisor={false}
              role="rrhh"
              onNavigateEmployee={() => handleNavigate('dashboard')}
              allowedSocietyId={sessionRoles.includes('rrhh_gerontalia') ? GERONTALIA_ID : undefined}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'supervisor' || session.view === 'supervisor_gerontalia') {
      const isGerontaliaSupervisor = sessionRoles.includes('supervisor_gerontalia');
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <RRHHPanel
              email={session.email}
              onLogout={handleLogout}
              isSupervisor={true}
              role="supervisor"
              onNavigateEmployee={() => handleNavigate('dashboard')}
              allowedSocietyId={sessionRoles.includes('supervisor_gerontalia') ? GERONTALIA_ID : undefined}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'coordinador') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <CoordinadorPanel
              email={session.email}
              onLogout={handleLogout}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'administracion') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <AdministracionPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'calidad') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <CalidadPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'formacion') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <FormacionPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'crm') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <CrmPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'mantenimiento') {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <MantenimientoPanel
              email={session.email}
              onLogout={handleLogout}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'crm_residencias' && session.canResidencias) {
      return (
        <AuthProvider>
          <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
            <CrmResidenciasPanel
              email={session.email}
              onLogout={handleLogout}
              onNavigateEmployee={() => handleNavigate('dashboard')}
              availableProfiles={profileOptions}
              onNavigateProfile={(v) => handleNavigate(v as AppView)}
            />
          </SocietyProvider>
        </AuthProvider>
      );
    }

    if (session.view === 'dashboard') {
      const theme = societies.find((s) => s.id === session.activeSocietyId) ?? null;
      if (theme) {
        // Determine back-navigation based on the user's role
        const backNav: { label: string; view: AppView; color: string; border: string } | null =
          sessionRoles.includes('admin')                    ? { label: 'Volver a Admin',          view: 'admin',          color: '#FCA5A5', border: 'rgba(239,68,68,0.3)'   } :
          sessionRoles.includes('rrhh')                     ? { label: 'Volver a RRHH',           view: 'rrhh',           color: '#7DD3FC', border: 'rgba(3,105,161,0.3)'   } :
          sessionRoles.includes('rrhh_gerontalia')          ? { label: 'Volver a RRHH',           view: 'rrhh',           color: '#7DD3FC', border: 'rgba(3,105,161,0.3)'   } :
          sessionRoles.includes('supervisor')               ? { label: 'Volver a Supervisor',     view: 'supervisor',     color: '#7DD3FC', border: 'rgba(3,105,161,0.3)'   } :
          sessionRoles.includes('supervisor_gerontalia')    ? { label: 'Volver a Supervisor',     view: 'supervisor',     color: '#7DD3FC', border: 'rgba(3,105,161,0.3)'   } :
          sessionRoles.includes('prevencion')               ? { label: 'Volver a Prevencion',     view: 'prevencion',     color: '#6EE7B7', border: 'rgba(5,150,105,0.3)'   } :
          sessionRoles.includes('prevencion_gerontalia')    ? { label: 'Volver a Prevencion',     view: 'prevencion',     color: '#6EE7B7', border: 'rgba(5,150,105,0.3)'   } :
          sessionRoles.includes('administracion')           ? { label: 'Volver a Administracion', view: 'administracion', color: '#93C5FD', border: 'rgba(37,99,235,0.3)'   } :
          sessionRoles.includes('calidad')                  ? { label: 'Volver a Protocolos',        view: 'calidad',        color: '#7DD3FC', border: 'rgba(3,105,161,0.3)'   } :
          sessionRoles.includes('formacion')                ? { label: 'Volver a Formacion',      view: 'formacion',      color: '#5EEAD4', border: 'rgba(13,148,136,0.3)'  } :
          null;

        return (
          <AuthProvider>
            <SocietyProvider defaultSocietyId={session.activeSocietyId ?? undefined} lockedSocietyId={lockedSocietyId}>
              <>
                {impersonating && (
                  <div
                    className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-4 py-2 text-sm font-medium"
                    style={{ backgroundColor: '#1E3A5F', color: '#BFDBFE', borderBottom: '1px solid #2563EB' }}
                  >
                    <div className="flex items-center gap-2">
                      <Eye size={14} style={{ color: '#60A5FA' }} />
                      <span>Viendo como: <strong style={{ color: '#fff' }}>{impersonating.nombre}</strong></span>
                    </div>
                    <button
                      onClick={handleStopImpersonating}
                      className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 hover:opacity-80"
                      style={{ backgroundColor: '#2563EB', color: '#fff' }}
                    >
                      <X size={12} />
                      Volver al Admin
                    </button>
                  </div>
                )}
                <div style={impersonating ? { paddingTop: '40px' } : undefined}>
                  <Dashboard
                    theme={theme}
                    onLogout={handleLogout}
                    email={impersonating ? impersonating.email : session.email}
                    impersonatingUserId={impersonating?.userId}
                    isAdmin={!impersonating && sessionRoles.includes('admin')}
                    onNavigateAdmin={!impersonating && sessionRoles.includes('admin') ? () => handleNavigate('admin') : undefined}
                    onNavigateRrhh={!impersonating && (sessionRoles.includes('rrhh') || sessionRoles.includes('rrhh_gerontalia')) ? () => handleNavigate('rrhh') : undefined}
                    onNavigateSupervisor={!impersonating && (sessionRoles.includes('supervisor') || sessionRoles.includes('supervisor_gerontalia')) ? () => handleNavigate('supervisor') : undefined}
                    availableProfiles={!impersonating ? profileOptions : undefined}
                    onNavigateProfile={!impersonating ? (v) => handleNavigate(v as AppView) : undefined}
                    onNavigateBack={!impersonating && backNav ? () => handleNavigate(backNav.view) : undefined}
                    backLabel={backNav?.label}
                    backColor={backNav?.color}
                    backBorder={backNav?.border}
                  />
                </div>
              </>
            </SocietyProvider>
          </AuthProvider>
        );
      }
    }
  }

  // Allow login attempt with just email + password
  const canLogin = !!(email.trim() && password);

  return (
    <div
      className="min-h-screen flex relative overflow-hidden"
      style={{
        backgroundImage: `url('${bgImage}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center 15%',
        backgroundRepeat: 'no-repeat',
      }}
    >
      {/* Full-page overlay */}
      <div className="absolute inset-0" style={{ backgroundColor: 'rgba(10, 30, 50, 0.55)' }} />

      {/* Left branding panel — visible only on large screens */}
      <div className="hidden lg:flex lg:w-[48%] relative z-10 flex-col justify-center items-center px-16">
        <div className={`transition-all duration-500 ${isTransitioning ? 'scale-90 opacity-0' : 'scale-100 opacity-100'}`}>
          {/* Decorative circle */}
          <div className="flex items-center justify-center mb-10 relative">
            <div className="absolute w-52 h-52 rounded-full" style={{ border: '1.5px solid rgba(255,255,255,0.18)' }} />
            <div className="absolute w-36 h-36 rounded-full" style={{ border: '1px solid rgba(255,255,255,0.1)' }} />
            <div
              className="w-24 h-24 rounded-3xl flex items-center justify-center shadow-2xl z-10 overflow-hidden"
              style={{ backgroundColor: '#FFFFFF', backdropFilter: 'blur(20px)', border: '1px solid rgba(255,255,255,0.8)' }}
            >
              <img src={BRAND_LOGO} alt="Resican" className="w-full h-full object-contain p-1.5" />
            </div>
          </div>

          <h1 className="text-4xl font-bold text-white text-center mb-3 tracking-tight drop-shadow-lg">
            {selected ? selected.name : 'Portal de Empleado'}
          </h1>
          <p className="text-white/75 text-center text-base max-w-xs mx-auto leading-relaxed">
            {selected ? 'Accede a tu espacio de trabajo y gestiona tus recursos empresariales' : 'Introduce tus credenciales para acceder'}
          </p>
        </div>

        <div className="mt-12 space-y-3 w-full max-w-xs">
          {['Gestion de nominas y documentos', 'Solicitudes y aprobaciones', 'Directorio y comunicados'].map((text, i) => (
            <div
              key={i}
              className="flex items-center gap-3 px-5 py-3 rounded-xl"
              style={{ backgroundColor: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', backdropFilter: 'blur(8px)' }}
            >
              <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: selected?.accent ?? '#F59E0B' }} />
              <span className="text-white/85 text-sm">{text}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right Panel - Glass card form */}
      <div className="flex-1 relative z-10 flex items-center justify-center px-4 sm:px-8 py-10">
        <div
          className="w-full max-w-md rounded-3xl shadow-2xl px-8 py-9"
          style={{
            backgroundColor: 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(24px)',
            border: '1px solid rgba(255,255,255,0.6)',
          }}
        >
          {/* Mobile branding */}
          <div className="lg:hidden flex items-center justify-center mb-6">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center overflow-hidden"
              style={{ backgroundColor: '#FFFFFF', border: `2px solid ${selected ? selected.border : '#BFDBFE'}` }}
            >
              <img src={BRAND_LOGO} alt="Resican" className="w-full h-full object-contain p-1" />
            </div>
          </div>

          <div className="mb-7">
            <h2 className="text-2xl font-bold tracking-tight" style={{ color: '#0F172A' }}>
              Iniciar Sesion
            </h2>
            <p className="mt-1.5 text-sm" style={{ color: '#64748B' }}>
              Introduce tus credenciales para acceder
            </p>
          </div>

          {/* Email */}
          <div className="mb-4">
            <label className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#475569' }}>
              Correo electronico
            </label>
            <div className="relative">
              <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: '#94A3B8' }} />
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setLoginError(''); }}
                placeholder="tu@empresa.com"
                className="w-full pl-10 pr-4 py-3 rounded-xl text-sm outline-none transition-all duration-200"
                style={{
                  backgroundColor: '#F8FAFC',
                  border: `1.5px solid ${loginError ? '#EF4444' : '#E2E8F0'}`,
                  color: '#1E293B',
                }}
              />
            </div>
          </div>

          {/* Password */}
          <div className="mb-2">
            <label className="block text-xs font-semibold mb-2 uppercase tracking-wider" style={{ color: '#475569' }}>
              Contrasena
            </label>
            <div className="relative">
              <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: '#94A3B8' }} />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setLoginError(''); }}
                placeholder="Introduce tu contrasena"
                className="w-full pl-10 pr-11 py-3 rounded-xl text-sm outline-none transition-all duration-200"
                style={{
                  backgroundColor: '#F8FAFC',
                  border: `1.5px solid ${loginError ? '#EF4444' : '#E2E8F0'}`,
                  color: '#1E293B',
                }}
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3.5 top-1/2 -translate-y-1/2 cursor-pointer" style={{ color: '#94A3B8' }}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Error */}
          {loginError && (
            <p className="text-xs text-red-500 mb-3 mt-2 pl-1">{loginError}</p>
          )}

          {/* Forgot password */}
          <div className="flex items-center justify-end mb-6 mt-4">
            <button
              onClick={() => setShowForgotPassword(true)}
              className="text-xs font-medium cursor-pointer transition-opacity hover:opacity-70"
              style={{ color: '#0369A1' }}
            >
              Olvidaste tu contrasena?
            </button>
          </div>

          {/* Submit */}
          <button
            onClick={handleLogin}
            disabled={!canLogin || loginLoading}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-white font-semibold text-sm transition-all duration-200 cursor-pointer disabled:cursor-not-allowed"
            style={{
              background: canLogin
                ? (selected ? `linear-gradient(135deg, ${selected.gradientFrom}, ${selected.gradientTo})` : 'linear-gradient(135deg, #0C4A6E, #0369A1)')
                : '#CBD5E1',
              opacity: canLogin && !loginLoading ? 1 : 0.65,
              boxShadow: canLogin ? '0 4px 16px rgba(3,105,161,0.35)' : 'none',
            }}
          >
            {loginLoading ? <RefreshCw size={16} className="animate-spin" /> : <><span>Entrar</span><ArrowRight size={16} /></>}
          </button>

          <p className="text-center mt-5 text-xs" style={{ color: '#94A3B8' }}>
            Problemas para acceder? Contacta al departamento de TI
          </p>

          {/* Quick PIN clock-in */}
          <div className="mt-5 pt-5 space-y-2.5" style={{ borderTop: '1px solid #E2E8F0' }}>
            <button
              onClick={() => setShowVehicleModal(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 cursor-pointer hover:opacity-80"
              style={{ backgroundColor: '#000000', color: '#FFFFFF', border: '1.5px solid #1E293B' }}
            >
              <Clock size={15} />
              REGISTRO DE JORNADA
            </button>
            <div className="flex items-center justify-center gap-1.5 mt-1">
              <span className="text-[10px] font-mono" style={{ color: '#94A3B8' }}>Versión {APP_VERSION}</span>
              {!isVersionNewer(latestVersion, APP_VERSION) ? (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold" style={{ color: '#16A34A' }}>
                  <CheckCircle2 size={9} /> Actualizado
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold cursor-pointer hover:underline"
                  style={{ color: '#DC2626' }}
                >
                  <AlertCircle size={9} /> Hay una versión superior ({latestVersion}) — recarga la web
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {showVehicleModal && <JornadaModal onClose={() => setShowVehicleModal(false)} />}
      {showForgotPassword && <ForgotPasswordModal onClose={() => setShowForgotPassword(false)} />}
      {resetToken && (
        <ResetPasswordModal
          token={resetToken}
          email={resetEmail}
          onClose={() => { setResetToken(null); setResetEmail(''); }}
        />
      )}
    </div>
  );
}

// ─── Forgot Password Modal ───────────────────────────────────────────────────

function ForgotPasswordModal({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<'request' | 'sent'>('request');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    setError('');
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Introduce un correo válido.');
      return;
    }
    setLoading(true);
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      const resp = await fetch(`${supabaseUrl}/functions/v1/password-reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${anonKey}`,
          'Apikey': anonKey,
        },
        body: JSON.stringify({ action: 'request', email: email.trim().toLowerCase(), app_url: window.location.origin }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(typeof body.error === 'string' ? body.error : 'Error al procesar la solicitud');
      }
      setStep('sent');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al procesar la solicitud');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
    >
      <div className="bg-white rounded-2xl w-full max-w-sm mx-4 shadow-2xl overflow-hidden">
        <div
          className="px-6 py-4 flex items-center justify-between"
          style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
              <KeyRound size={15} className="text-white" />
            </div>
            <h2 className="text-white font-semibold text-sm">Recuperar Contrasena</h2>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#fff' }}
          >
            <X size={14} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {step === 'request' ? (
            <>
              <p className="text-sm" style={{ color: '#475569' }}>
                Introduce tu correo electronico y te enviaremos un enlace para restablecer tu contrasena.
              </p>
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
                  Correo electronico
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                  placeholder="tu@empresa.com"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none"
                  style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                />
              </div>
              {error && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
                  <AlertCircle size={13} style={{ color: '#DC2626' }} />
                  <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
                </div>
              )}
              <button
                onClick={handleSubmit}
                disabled={loading || !email.trim()}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ backgroundColor: '#0F172A' }}
              >
                {loading ? <RefreshCw size={14} className="animate-spin" /> : <ArrowRight size={14} />}
                Enviar enlace
              </button>
            </>
          ) : (
            <div className="flex flex-col items-center py-4 text-center gap-3">
              <div className="w-14 h-14 rounded-full flex items-center justify-center" style={{ backgroundColor: '#ECFDF5', border: '2px solid #6EE7B7' }}>
                <CheckCircle2 size={28} style={{ color: '#065F46' }} />
              </div>
              <p className="font-semibold text-sm" style={{ color: '#065F46' }}>Correo enviado correctamente</p>
              <p className="text-xs" style={{ color: '#94A3B8' }}>
                Si el correo existe en nuestra base de datos, recibiras un mensaje con instrucciones para restablecer tu contrasena. Revisa tu bandeja de entrada y la carpeta de spam.
              </p>
              <button
                onClick={onClose}
                className="mt-2 w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}
              >
                Cerrar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Reset Password Modal ────────────────────────────────────────────────────

function ResetPasswordModal({ token, email, onClose }: { token: string; email: string; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const rules = [
    { label: 'Minimo 8 caracteres', ok: password.length >= 8 },
    { label: '1 mayuscula', ok: /[A-Z]/.test(password) },
    { label: '1 minuscula', ok: /[a-z]/.test(password) },
    { label: '1 numero', ok: /[0-9]/.test(password) },
    { label: '1 simbolo', ok: /[^A-Za-z0-9]/.test(password) },
  ];
  const allRulesOk = rules.every((r) => r.ok);
  const canSubmit = allRulesOk && password === confirm && password.length > 0;

  const handleSubmit = async () => {
    setError('');
    if (!allRulesOk) { setError('La contrasena no cumple los requisitos.'); return; }
    if (password !== confirm) { setError('Las contrasenas no coinciden.'); return; }
    setLoading(true);
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      const resp = await fetch(`${supabaseUrl}/functions/v1/password-reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${anonKey}`,
          'Apikey': anonKey,
        },
        body: JSON.stringify({ action: 'reset', token, email, password }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(typeof body.error === 'string' ? body.error : 'Error al restablecer la contrasena');
      }
      setDone(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al restablecer la contrasena');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
    >
      <div className="bg-white rounded-2xl w-full max-w-sm mx-4 shadow-2xl overflow-hidden">
        <div
          className="px-6 py-4 flex items-center justify-between"
          style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}>
              <KeyRound size={15} className="text-white" />
            </div>
            <h2 className="text-white font-semibold text-sm">Nueva Contrasena</h2>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#fff' }}
          >
            <X size={14} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {done ? (
            <div className="flex flex-col items-center py-4 text-center gap-3">
              <div className="w-14 h-14 rounded-full flex items-center justify-center" style={{ backgroundColor: '#ECFDF5', border: '2px solid #6EE7B7' }}>
                <CheckCircle2 size={28} style={{ color: '#065F46' }} />
              </div>
              <p className="font-semibold text-sm" style={{ color: '#065F46' }}>Contrasena actualizada</p>
              <p className="text-xs" style={{ color: '#94A3B8' }}>Ya puedes iniciar sesion con tu nueva contrasena.</p>
              <button
                onClick={onClose}
                className="mt-2 w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}
              >
                Iniciar sesion
              </button>
            </div>
          ) : (
            <>
              <p className="text-sm" style={{ color: '#475569' }}>
                Introduce tu nueva contrasena para <strong>{email}</strong>.
              </p>

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
                  Nueva contrasena
                </label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                    placeholder="Minimo 8 caracteres"
                    className="w-full px-4 pr-10 py-2.5 rounded-xl text-sm outline-none"
                    style={{ border: '1.5px solid #E2E8F0', color: '#1E293B', backgroundColor: '#F8FAFC' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ color: '#94A3B8' }}
                  >
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="mt-2 space-y-1">
                  {rules.map((r) => (
                    <div key={r.label} className="flex items-center gap-1.5 text-xs" style={{ color: r.ok ? '#16A34A' : '#94A3B8' }}>
                      {r.ok ? <CheckCircle2 size={11} /> : <span style={{ width: 11, height: 11, borderRadius: '50%', border: '1px solid #CBD5E1', display: 'inline-block' }} />}
                      {r.label}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wider" style={{ color: '#64748B' }}>
                  Confirmar contrasena
                </label>
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setError(''); }}
                  placeholder="Repite la nueva contrasena"
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none"
                  style={{
                    border: `1.5px solid ${confirm && confirm !== password ? '#FECACA' : '#E2E8F0'}`,
                    color: '#1E293B', backgroundColor: '#F8FAFC',
                  }}
                />
                {confirm && confirm !== password && (
                  <p className="text-xs mt-1" style={{ color: '#DC2626' }}>Las contrasenas no coinciden</p>
                )}
              </div>

              {error && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
                  <AlertCircle size={13} style={{ color: '#DC2626' }} />
                  <p className="text-xs" style={{ color: '#DC2626' }}>{error}</p>
                </div>
              )}

              <button
                onClick={handleSubmit}
                disabled={loading || !canSubmit}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ backgroundColor: '#0F172A' }}
              >
                {loading ? <RefreshCw size={14} className="animate-spin" /> : <KeyRound size={14} />}
                Cambiar contrasena
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── PrevencionDocsFullView ───────────────────────────────────────────────────

interface PrevDoc {
  id: string;
  nombre_archivo: string;
  tipo: string | null;
  created_at: string;
  wasabi_key: string | null;
  folder_id: string;
  folder_nombre: string;
  society_id: string;   // text (UUID string) from updated RPC
  society_nombre: string;
  folder_centro_id?: string | null;
  folder_centro_nombre?: string;
  puesto_tags?: string[] | null;
}

function PrevencionDocsFullView({ theme, userId }: { theme: SocietyTheme; userId?: string | null }) {
  const [allDocs, setAllDocs] = useState<PrevDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [{ data: docs }, { data: logs }] = await Promise.all([
          supabase.rpc('get_my_prl_documents', userId ? { p_user_id: userId } : {}),
          supabase.from('prl_download_logs').select('document_id'),
        ]);
        const d = (docs ?? []) as PrevDoc[];
        setAllDocs(d);
        setExpandedGroups(new Set());
        setDownloadedIds(new Set((logs ?? []).map((l: { document_id: string }) => l.document_id)));
      } catch {
        setAllDocs([]);
      } finally {
        setLoading(false);
      }
    })();
  }, [userId]);

  const filtered = search.trim()
    ? allDocs.filter((d) =>
        d.nombre_archivo.toLowerCase().includes(search.toLowerCase()) ||
        d.folder_nombre.toLowerCase().includes(search.toLowerCase()) ||
        d.society_nombre.toLowerCase().includes(search.toLowerCase())
      )
    : allDocs;

  const groups = (() => {
    const map = new Map<string, { group_id: string; society_id: string; society_nombre: string; centro_nombre: string | null; docs: PrevDoc[] }>();
    for (const doc of filtered) {
      const centroNombre = doc.folder_centro_nombre?.trim() || null;
      const groupId = `${doc.society_id}:${doc.folder_centro_id ?? 'sin-centro'}`;
      if (!map.has(groupId)) {
        map.set(groupId, { group_id: groupId, society_id: doc.society_id, society_nombre: doc.society_nombre, centro_nombre: centroNombre, docs: [] });
      }
      map.get(groupId)!.docs.push(doc);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.society_nombre.localeCompare(b.society_nombre) || (a.centro_nombre ?? '').localeCompare(b.centro_nombre ?? '')
    );
  })();

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const isPdf = (d: PrevDoc) => d.tipo === 'application/pdf' || /\.pdf$/i.test(d.nombre_archivo);
  const isImage = (d: PrevDoc) => d.tipo?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(d.nombre_archivo);

  const handleDownload = async (doc: PrevDoc) => {
    if (!doc.wasabi_key || downloading.has(doc.id)) return;
    setDownloadError(null);
    setDownloading((prev) => new Set(prev).add(doc.id));
    try {
      await downloadFromWasabi(doc.wasabi_key, doc.nombre_archivo);
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: emp } = await supabase
          .from('empleados')
          .select('id')
          .eq('user_id', user.id)
          .maybeSingle();
        await supabase.from('prl_download_logs').insert({
          document_id: doc.id,
          user_id: user.id,
          empleado_id: emp?.id ?? null,
        });
        setDownloadedIds((prev) => new Set(prev).add(doc.id));
      }
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'No se pudo descargar el documento');
    } finally {
      setDownloading((prev) => { const s = new Set(prev); s.delete(doc.id); return s; });
    }
  };

  function fileColor(d: PrevDoc) {
    if (isPdf(d)) return { color: '#DC2626', bg: '#FEF2F2', border: '#FECACA' };
    if (isImage(d)) return { color: '#D97706', bg: '#FFFBEB', border: '#FDE68A' };
    if (d.tipo?.includes('word') || d.tipo?.includes('document')) return { color: '#2563EB', bg: '#EFF6FF', border: '#BFDBFE' };
    if (d.tipo?.includes('sheet') || d.tipo?.includes('excel')) return { color: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0' };
    return { color: '#475569', bg: '#F8FAFC', border: '#E2E8F0' };
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}>
          <ShieldCheck size={18} style={{ color: '#065F46' }} />
        </div>
        <div>
          <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>Documentos Prevención</h3>
          {!loading && (
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {allDocs.length} documento{allDocs.length !== 1 ? 's' : ''} disponible{allDocs.length !== 1 ? 's' : ''}
              {search.trim() && filtered.length !== allDocs.length && ` · ${filtered.length} resultado${filtered.length !== 1 ? 's' : ''}`}
            </p>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative w-full">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94A3B8' }} />
        <input
          type="text"
          placeholder="Buscar documentos..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-10 pr-10 py-3 text-sm rounded-xl transition-all duration-200 outline-none"
          style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
        />
        {search && (
          <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer hover:opacity-70" style={{ color: '#94A3B8' }}>
            <X size={14} />
          </button>
        )}
      </div>

      {downloadError && (
        <div className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}>
          <span>{downloadError}</span>
          <button onClick={() => setDownloadError(null)} className="cursor-pointer font-semibold">Cerrar</button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} />
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center rounded-2xl" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4" style={{ backgroundColor: '#ECFDF5' }}>
            <ShieldCheck size={26} style={{ color: '#6EE7B7' }} />
          </div>
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            {search.trim() ? 'Sin resultados para tu búsqueda' : 'Sin documentos de prevención'}
          </p>
          <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
            {search.trim() ? 'Prueba con otro término' : 'Tu responsable de PRL los subirá aquí'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const isOpen = expandedGroups.has(group.group_id);
            return (
              <div key={group.group_id} className="rounded-2xl overflow-hidden" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
                <button
                  onClick={() => toggleGroup(group.group_id)}
                  className="w-full flex items-center justify-between px-5 py-3.5 cursor-pointer transition-colors duration-150 hover:opacity-90"
                  style={{ backgroundColor: '#ECFDF5', borderBottom: isOpen ? `1px solid ${theme.border}` : 'none' }}
                >
                  <div className="flex items-center gap-2.5">
                    <Building2 size={15} style={{ color: '#065F46' }} />
                    <span className="text-sm font-semibold" style={{ color: '#065F46' }}>{group.society_nombre}</span>
                    {group.centro_nombre && (
                      <span className="text-xs font-medium truncate max-w-[160px]" style={{ color: '#B45309' }}>{group.centro_nombre}</span>
                    )}
                    <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: '#D1FAE5', color: '#065F46' }}>
                      {group.docs.length}
                    </span>
                  </div>
                  {isOpen ? <ChevronUp size={15} style={{ color: '#065F46' }} /> : <ChevronDown size={15} style={{ color: '#065F46' }} />}
                </button>

                {isOpen && (
                  <div className="divide-y" style={{ borderColor: theme.border }}>
                    {group.docs.map((doc) => {
                      const fc = fileColor(doc);
                      const isDownloaded = downloadedIds.has(doc.id);
                      const isInProgress = downloading.has(doc.id);
                      return (
                        <div key={doc.id} className="flex items-center gap-3 px-5 py-3 transition-colors duration-100 hover:bg-slate-50">
                          {/* File type icon */}
                          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: fc.bg, border: `1px solid ${fc.border}` }}>
                            <FileText size={14} style={{ color: fc.color }} />
                          </div>

                          {/* Name + folder */}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate" style={{ color: '#1E293B' }}>{doc.nombre_archivo}</p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <Folder size={10} style={{ color: '#94A3B8' }} />
                              <p className="text-xs truncate" style={{ color: '#94A3B8' }}>
                                {doc.folder_nombre} · {new Date(doc.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </p>
                              {doc.puesto_tags && doc.puesto_tags.length > 0 && doc.puesto_tags.map((pt) => (
                                <span key={pt} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-semibold"
                                  style={{ backgroundColor: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' }}>
                                  <Tag size={8} />{pt}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Downloaded badge */}
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {isDownloaded ? (
                              <div className="flex items-center gap-1 px-2 py-1 rounded-lg" style={{ backgroundColor: '#ECFDF5', border: '1px solid #6EE7B7' }}>
                                <AlertCircle size={11} style={{ color: '#065F46' }} />
                                <span className="text-xs font-semibold" style={{ color: '#065F46' }}>Descargado</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 px-2 py-1 rounded-lg" style={{ backgroundColor: '#FFF7ED', border: '1px solid #FED7AA' }}>
                                <AlertCircle size={11} style={{ color: '#C2410C' }} />
                                <span className="text-xs font-semibold" style={{ color: '#C2410C' }}>Pendiente</span>
                              </div>
                            )}

                            {/* Download button */}
                            {doc.wasabi_key && (
                              <button
                                onClick={() => handleDownload(doc)}
                                disabled={isInProgress}
                                className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer hover:opacity-70 transition-opacity disabled:opacity-50"
                                style={{ color: '#065F46', backgroundColor: '#ECFDF5', border: '1px solid #6EE7B7' }}
                                title="Descargar"
                              >
                                {isInProgress
                                  ? <RefreshCw size={13} className="animate-spin" />
                                  : <Download size={13} />}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl" style={{ backgroundColor: theme.primaryLight, border: `1px solid ${theme.border}` }}>
        <Tag size={11} style={{ color: theme.textSecondary }} />
        <p className="text-xs" style={{ color: theme.textSecondary }}>
          Tus tags de prevención determinan los documentos que recibes
        </p>
      </div>
    </div>
  );
}

// ─── Employee Nominas View ────────────────────────────────────────────────────

const MES_NOMBRES_EMP = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

interface NominaRow {
  id: string;
  dni: string;
  anio: number;
  mes: number;
  wasabi_key: string;
  nombre_archivo: string;
  tamano_bytes: number;
  created_at: string;
  sociedad_nombre: string;
}

function MisNominasView({ theme, userId: propUserId }: { theme: SocietyTheme; userId?: string | null }) {
  const [nominas, setNominas] = useState<NominaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const currentYear = new Date().getFullYear();
  const [filterAnio, setFilterAnio] = useState(String(currentYear));

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const resolvedUserId = propUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
        if (!resolvedUserId || cancelled) { setLoading(false); return; }

        const { data: empData } = await supabase
          .from('empleados')
          .select('dni')
          .eq('user_id', resolvedUserId)
          .maybeSingle();

        const resolvedDni = empData?.dni ?? (await supabase.from('user_profiles').select('dni').eq('id', resolvedUserId).maybeSingle()).data?.dni;
        if (!resolvedDni || cancelled) { setLoading(false); return; }

        const { data } = await supabase
          .from('nominas')
          .select('id, dni, anio, mes, wasabi_key, nombre_archivo, tamano_bytes, created_at, sociedad_nombre')
          .eq('dni', resolvedDni)
          .order('anio', { ascending: false })
          .order('mes', { ascending: false });

        if (!cancelled) setNominas((data ?? []) as NominaRow[]);
      } catch { /* silent */ } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [propUserId]);

  const aniosDisponibles = [...new Set(nominas.map((n) => n.anio))].sort((a, b) => b - a);
  const filtered = filterAnio ? nominas.filter((n) => String(n.anio) === filterAnio) : nominas;

  const handleDownload = async (nomina: NominaRow) => {
    if (downloading.has(nomina.id)) return;
    setDownloading((prev) => new Set(prev).add(nomina.id));
    try {
      await downloadFromWasabi(nomina.wasabi_key, nomina.nombre_archivo);
    } catch { /* silent */ } finally {
      setDownloading((prev) => { const s = new Set(prev); s.delete(nomina.id); return s; });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: theme.primaryLight }}>
            <Zap size={18} style={{ color: theme.primary }} />
          </div>
          <div>
            <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>Mis Nominas</h3>
            {!loading && (
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {filtered.length} nomina{filtered.length !== 1 ? 's' : ''} disponible{filtered.length !== 1 ? 's' : ''}
              </p>
            )}
          </div>
        </div>
        <select
          value={filterAnio}
          onChange={(e) => setFilterAnio(e.target.value)}
          className="px-3 py-2 rounded-xl text-sm outline-none cursor-pointer"
          style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
        >
          <option value={String(currentYear)}>{currentYear}</option>
          <option value={String(currentYear - 1)}>{currentYear - 1}</option>
        </select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw size={20} className="animate-spin" style={{ color: '#94A3B8' }} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center py-16 rounded-2xl text-center" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4" style={{ backgroundColor: theme.primaryLight }}>
            <Zap size={26} style={{ color: theme.primary, opacity: 0.4 }} />
          </div>
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>No hay nominas disponibles</p>
          <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>Tu departamento de RRHH las subira aqui</p>
        </div>
      ) : (
        <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
          {/* Group by year */}
          {(() => {
            const byYear = new Map<number, NominaRow[]>();
            for (const n of filtered) {
              if (!byYear.has(n.anio)) byYear.set(n.anio, []);
              byYear.get(n.anio)!.push(n);
            }
            return Array.from(byYear.entries())
              .sort(([a], [b]) => b - a)
              .map(([anio, rows]) => (
              <div key={anio}>
                <div className="px-5 py-2.5 flex items-center gap-2" style={{ backgroundColor: theme.primaryLight, borderBottom: `1px solid ${theme.border}` }}>
                  <span className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.primary }}>{anio}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: theme.bg, color: theme.textSecondary }}>{rows.length}</span>
                </div>
                <div>
                  {[...rows].sort((a, b) => b.mes - a.mes || (a.sociedad_nombre ?? '').localeCompare(b.sociedad_nombre ?? '')).map((n, idx) => {
                    const isInProgress = downloading.has(n.id);
                    return (
                      <div key={n.id} className="flex items-center gap-4 px-5 py-4 transition-colors" style={{ borderTop: idx === 0 ? 'none' : `1px solid ${theme.border}`, backgroundColor: theme.bgCard }}>
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primaryLight, border: `1px solid ${theme.border}` }}>
                          <FileText size={16} style={{ color: theme.primary }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                              {n.nombre_archivo || `Nomina ${MES_NOMBRES_EMP[n.mes]} ${n.anio}`}
                            </p>
                            {n.sociedad_nombre && (
                              <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0" style={{ backgroundColor: theme.primaryLight, color: theme.primary }}>
                                {n.sociedad_nombre}
                              </span>
                            )}
                          </div>
                          <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                            {(n.tamano_bytes / 1024).toFixed(0)} KB · {new Date(n.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </p>
                        </div>
                        <button
                          onClick={() => handleDownload(n)}
                          disabled={isInProgress}
                          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all duration-150 disabled:opacity-50"
                          style={{ backgroundColor: theme.primary, color: '#FFFFFF' }}
                        >
                          {isInProgress
                            ? <RefreshCw size={13} className="animate-spin" />
                            : <Download size={13} />}
                          {isInProgress ? 'Descargando...' : 'Descargar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </div>
      )}
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

function Dashboard({
  theme,
  onLogout,
  email,
  impersonatingUserId,
  isAdmin,
  onNavigateAdmin,
  onNavigateRrhh,
  onNavigateSupervisor,
  onNavigateBack,
  availableProfiles,
  onNavigateProfile,
  backLabel,
  backColor,
  backBorder,
}: {
  theme: SocietyTheme;
  onLogout: () => void;
  email: string;
  impersonatingUserId?: string;
  isAdmin?: boolean;
  onNavigateAdmin?: () => void;
  onNavigateRrhh?: () => void;
  onNavigateSupervisor?: () => void;
  onNavigateBack?: () => void;
  availableProfiles?: ProfileOption[];
  onNavigateProfile?: (view: string) => void;
  backLabel?: string;
  backColor?: string;
  backBorder?: string;
}) {
  const Icon = iconMap[theme.logoIcon];
  const [activeTab, setActiveTab] = useState('resumen');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserNombre, setCurrentUserNombre] = useState('');
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showChangePin, setShowChangePin] = useState(false);
  const [activeDeviceCount, setActiveDeviceCount] = useState<number | null>(null);
  const [assignedVehicle, setAssignedVehicle] = useState<any>(null);
  const [notifications, setNotifications] = useState<{ id: string; tipo: string; titulo: string; descripcion: string; leida: boolean; created_at: string }[]>([]);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [tabBadges, setTabBadges] = useState<Record<string, number>>({});

  useEffect(() => {
    if (impersonatingUserId) {
      setCurrentUserId(impersonatingUserId);
      supabase.from('user_profiles').select('nombre').eq('id', impersonatingUserId).maybeSingle()
        .then(({ data }) => setCurrentUserNombre(data?.nombre ?? email));
      return;
    }
    supabase.auth.getSession().then(({ data: { session } }) => {
      const uid = session?.user?.id ?? null;
      setCurrentUserId(uid);
      if (uid) {
        supabase.from('user_profiles').select('nombre').eq('id', uid).maybeSingle()
          .then(({ data }) => setCurrentUserNombre(data?.nombre ?? email));
      }
    });
  }, [email, impersonatingUserId]);

useEffect(() => {
  (async () => {
    const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
    if (!resolvedUserId) { setActiveDeviceCount(0); return; }

    const { data: empleadoData } = await supabase
      .from('empleados')
      .select('id')
      .eq('user_id', resolvedUserId)
      .maybeSingle();

    const realEmpleadoId = empleadoData?.id ?? resolvedUserId;

    const { count, error } = await supabase
      .from('dispositivos')
      .select('*', { count: 'exact', head: true })
      .eq('estado_id', 1)
      .eq('empleado_id', realEmpleadoId);

    setActiveDeviceCount(!error && count !== null ? count : 0);
  })();
}, [impersonatingUserId]);

useEffect(() => {
  (async () => {
    const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
    if (!resolvedUserId) { setAssignedVehicle(null); return; }
    const { data } = await supabase.from('vehicles').select('*').eq('current_user_id', resolvedUserId).maybeSingle();
    setAssignedVehicle(data);
  })();
}, [impersonatingUserId]);

useEffect(() => {
  (async () => {
    const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
    if (!resolvedUserId) return;
    const { data } = await supabase
      .from('notificaciones_empleado')
      .select('id, tipo, titulo, descripcion, leida, created_at')
      .eq('user_id', resolvedUserId)
      .order('created_at', { ascending: false })
      .limit(20);
    setNotifications(data ?? []);
  })();
}, [impersonatingUserId]);

  // ── Tab badge counts: fetch new items since last_seen_at per tab ──
  useEffect(() => {
    (async () => {
      const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
      if (!resolvedUserId) return;

      const { data: seenRows } = await supabase
        .from('tab_last_seen')
        .select('tab_id, last_seen_at')
        .eq('user_id', resolvedUserId);
      const seenMap: Record<string, string> = {};
      for (const r of (seenRows ?? []) as { tab_id: string; last_seen_at: string }[]) {
        seenMap[r.tab_id] = r.last_seen_at;
      }

      const { data: empData } = await supabase
        .from('empleados')
        .select('dni, user_id')
        .eq('user_id', resolvedUserId)
        .maybeSingle();
      const dni = empData?.dni ?? (await supabase.from('user_profiles').select('dni').eq('id', resolvedUserId).maybeSingle()).data?.dni ?? null;

      const { data: profileData } = await supabase
        .from('user_profiles')
        .select('nombre')
        .eq('id', resolvedUserId)
        .maybeSingle();
      const empNombre = profileData?.nombre ?? '';

      const badges: Record<string, number> = {};

      if (dni) {
        let nominaQuery = supabase.from('nominas').select('*', { count: 'exact', head: true }).eq('dni', dni);
        if (seenMap['nominas']) nominaQuery = nominaQuery.gt('created_at', seenMap['nominas']);
        const { count: nominaCount } = await nominaQuery;
        if (nominaCount && nominaCount > 0) badges['nominas'] = nominaCount;
      }

      let docsQuery = supabase.from('documents').select('*', { count: 'exact', head: true }).eq('folder', 'publico').or(`usuario_destino_id.eq.${resolvedUserId},usuario_destino_email.ilike.${email}`);
      if (seenMap['misdocumentos']) docsQuery = docsQuery.gt('fecha_subida', seenMap['misdocumentos']);
      const { count: docsCount } = await docsQuery;
      if (docsCount && docsCount > 0) badges['misdocumentos'] = docsCount;

      let calQuery = supabase.from('calidad_documentos').select('*', { count: 'exact', head: true });
      if (seenMap['calidad']) calQuery = calQuery.gt('created_at', seenMap['calidad']);
      const { count: calCount } = await calQuery;
      if (calCount && calCount > 0) badges['calidad'] = calCount;

      try {
        const { data: prlDocs } = await supabase.rpc('get_my_prl_documents', resolvedUserId !== (await supabase.auth.getUser()).data.user?.id ? { p_user_id: resolvedUserId } : {});
        const prlList = (prlDocs ?? []) as { created_at: string }[];
        const prlSeen = seenMap['prevencion'];
        const prlNew = prlSeen ? prlList.filter((d) => new Date(d.created_at) > new Date(prlSeen)) : prlList;
        if (prlNew.length > 0) badges['prevencion'] = prlNew.length;
      } catch { /* skip */ }

      let incQuery = supabase.from('incidencias').select('*', { count: 'exact', head: true }).or(`creado_por_id.eq.${resolvedUserId}`);
      if (seenMap['incidencias']) incQuery = incQuery.gt('fecha_creacion', seenMap['incidencias']);
      const { count: incCount } = await incQuery;
      if (incCount && incCount > 0) badges['incidencias'] = incCount;

      if (empNombre) {
        let fichQuery = supabase.from('fichajes').select('*', { count: 'exact', head: true }).eq('nombre_empleado', empNombre);
        if (seenMap['fichajes']) fichQuery = fichQuery.gt('timestamp', seenMap['fichajes']);
        const { count: fichCount } = await fichQuery;
        if (fichCount && fichCount > 0) badges['fichajes'] = fichCount;
      }

      const notifBase = () => supabase
        .from('notificaciones_empleado')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', resolvedUserId)
        .eq('leida', false);

      const { count: formacionNotifCount } = await notifBase().eq('tipo', 'formacion');
      if (formacionNotifCount && formacionNotifCount > 0) badges['formacion'] = formacionNotifCount;

      const { count: docNotifCount } = await notifBase().eq('tipo', 'documento');
      if (docNotifCount && docNotifCount > 0) {
        badges['misdocumentos'] = (badges['misdocumentos'] ?? 0) + docNotifCount;
      }

      setTabBadges(badges);
    })();
  }, [impersonatingUserId, email]);

  const handleTabClick = (tabId: string) => {
    setActiveTab(tabId);
    setTabBadges((prev) => {
      if (!prev[tabId]) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    (async () => {
      const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
      if (!resolvedUserId) return;
      await supabase.from('tab_last_seen').upsert(
        { user_id: resolvedUserId, tab_id: tabId, last_seen_at: new Date().toISOString() },
        { onConflict: 'user_id,tab_id' }
      );
      const notifTipo = tabId === 'formacion' ? 'formacion' : tabId === 'misdocumentos' ? 'documento' : null;
      if (notifTipo) {
        await supabase
          .from('notificaciones_empleado')
          .update({ leida: true })
          .eq('user_id', resolvedUserId)
          .eq('tipo', notifTipo)
          .eq('leida', false);
        setNotifications((prev) => prev.map((n) => (n.tipo === notifTipo ? { ...n, leida: true } : n)));
      }
    })();
  };

  const [realCertificates, setRealCertificates] = useState<Certificate[]>([]);
  const [realExams, setRealExams] = useState<Exam[]>([]);
  const certificates = realCertificates.length > 0 ? realCertificates : (mockCertificates[theme.id] ?? []);

  useEffect(() => {
    (async () => {
      const resolvedUserId = impersonatingUserId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
      if (!resolvedUserId) { setRealExams([]); return; }
      const { data: emp } = await supabase.from('empleados').select('id').eq('user_id', resolvedUserId).maybeSingle();
      if (!emp?.id) { setRealExams([]); return; }
      const { data: asignaciones } = await supabase
        .from('examen_asignaciones')
        .select('id, examen_id, estado, puntuacion, intentos, fecha_asignacion, fecha_aprobacion, fecha_realizacion, tiempo_empleado_segundos, examenes ( nombre, descripcion, duracion_minutos, max_intentos )')
        .eq('empleado_id', emp.id)
        .order('created_at', { ascending: false });
      if (!asignaciones) { setRealExams([]); return; }

      const mapped: Exam[] = asignaciones.map((a: any) => ({
          id: a.id,
          examenId: a.examen_id,
          title: a.examenes?.nombre ?? 'Examen',
          course: a.examenes?.descripcion ?? '',
          date: a.fecha_asignacion ? new Date(a.fecha_asignacion).toLocaleDateString('es-ES') : '-',
          duration: a.examenes?.duracion_minutos ? `${a.examenes.duracion_minutos} min` : '-',
          status: (a.estado as Exam['status']) ?? 'pendiente',
          score: a.puntuacion ?? null,
          attempts: a.intentos ?? 0,
          maxAttempts: a.examenes?.max_intentos ?? 1,
        }));
      setRealExams(mapped);

      const { data: certs } = await supabase
        .from('certificados_examenes')
        .select('id, examen_id, fecha_emision, codigo_verificacion, examenes ( nombre, descripcion )')
        .eq('usuario_id', resolvedUserId)
        .order('fecha_emision', { ascending: false });
      const mappedCerts: Certificate[] = (certs ?? []).map((c: any) => ({
        id: c.id,
        title: c.examenes?.nombre ?? 'Certificado',
        issuer: 'Grupo Empresarial',
        category: 'Formacion',
        date: c.fecha_emision ? new Date(c.fecha_emision).toLocaleDateString('es-ES') : '-',
        expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toLocaleDateString('es-ES'),
        code: c.codigo_verificacion ?? c.id.slice(0, 8).toUpperCase(),
      }));
      setRealCertificates(mappedCerts);
    })();
  }, [impersonatingUserId]);

  const exams = realExams;

  const tabs = [
    { id: 'resumen', label: 'Resumen', icon: FileText },
    { id: 'nominas', label: 'Mis Nominas', icon: Zap },
    { id: 'misdocumentos', label: 'Mis Documentos', icon: FileText },
    { id: 'calidad', label: 'Protocolos', icon: ShieldCheck },
    { id: 'prevencion', label: 'Documentos PRL', icon: ShieldCheck },
    { id: 'formacion', label: 'Formacion', icon: GraduationCap },
    { id: 'incidencias', label: 'Incidencias', icon: AlertCircle },
    { id: 'fichajes', label: 'Fichajes', icon: Clock },
    { id: 'vacaciones', label: 'Vacaciones', icon: Plane },
  ];

  const [formacionSubTab, setFormacionSubTab] = useState<'moodle' | 'examenes' | 'certificados'>('moodle');

  return (
    <div className="min-h-screen transition-all duration-700" style={{ backgroundColor: theme.bg }}>
      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}
      {showChangePin && <ChangePinModal onClose={() => setShowChangePin(false)} />}
      {/* Header */}
      <header
        className="sticky top-0 z-50 transition-all duration-700"
        style={{ background: `linear-gradient(135deg, ${theme.gradientFrom}, ${theme.gradientTo})` }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {availableProfiles && onNavigateProfile ? (
              <ProfileSwitcher currentLabel="Empleado" options={availableProfiles} onNavigate={onNavigateProfile} headerText="#FFFFFF" />
            ) : (
              onNavigateBack && (
                <button
                  onClick={onNavigateBack}
                  className="flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 flex-shrink-0"
                  style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: backColor ?? '#FFFFFF', border: `1px solid ${backBorder ?? 'rgba(255,255,255,0.2)'}` }}
                >
                  <ArrowRight size={12} style={{ transform: 'rotate(180deg)' }} />
                  <span className="hidden sm:inline">{backLabel ?? 'Volver'}</span>
                </button>
              )
            )}
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center bg-white/15 backdrop-blur-sm border border-white/20 flex-shrink-0">
              {Icon ? <Icon size={18} className="text-white" /> : null}
            </div>
            <div className="min-w-0">
              <h1 className="text-white font-bold text-base sm:text-lg tracking-tight truncate">{theme.name}</h1>
              <p className="text-white/60 text-xs hidden sm:block">Portal del Empleado</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
            {isAdmin && onNavigateAdmin && (
              <button
                onClick={onNavigateAdmin}
                className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
                style={{ backgroundColor: 'rgba(239,68,68,0.2)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.3)' }}
              >
                <Shield size={12} />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}
            {onNavigateRrhh && (
              <button
                onClick={onNavigateRrhh}
                className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
                style={{ backgroundColor: 'rgba(3,105,161,0.2)', color: '#7DD3FC', border: '1px solid rgba(3,105,161,0.3)' }}
              >
                <Users size={12} />
                <span className="hidden sm:inline">Panel RRHH</span>
              </button>
            )}
            {onNavigateSupervisor && (
              <button
                onClick={onNavigateSupervisor}
                className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200"
                style={{ backgroundColor: 'rgba(3,105,161,0.2)', color: '#7DD3FC', border: '1px solid rgba(3,105,161,0.3)' }}
              >
                <Users size={12} />
                <span className="hidden sm:inline">Panel Supervisor</span>
              </button>
            )}
            <div className="relative">
              <button
                onClick={() => {
                  setShowNotifDropdown((v) => !v);
                  if (!showNotifDropdown && notifications.some(n => !n.leida)) {
                    const unreadIds = notifications.filter(n => !n.leida).map(n => n.id);
                    supabase.from('notificaciones_empleado').update({ leida: true }).in('id', unreadIds).then(() => {
                      setNotifications(prev => prev.map(n => ({ ...n, leida: true })));
                    });
                  }
                }}
                className="relative p-2 rounded-lg cursor-pointer flex-shrink-0"
                style={{ backgroundColor: 'rgba(255,255,255,0.1)' }}
              >
                <Bell size={16} className="text-white/80" />
                {notifications.filter(n => !n.leida).length > 0 && (
                  <div className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center text-white text-[9px] font-bold" style={{ backgroundColor: theme.accent }}>
                    {notifications.filter(n => !n.leida).length}
                  </div>
                )}
              </button>

              {showNotifDropdown && (
                <>
                  <div className="fixed inset-0 z-[90]" onClick={() => setShowNotifDropdown(false)} />
                  <div
                    className="fixed left-2 right-2 top-[64px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 rounded-2xl shadow-2xl z-[100] overflow-hidden"
                    style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}
                  >
                    <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid #E2E8F0' }}>
                      <div className="flex items-center gap-2">
                        <Bell size={14} style={{ color: '#0F172A' }} />
                        <span className="text-sm font-semibold" style={{ color: '#0F172A' }}>Notificaciones</span>
                      </div>
                      <button onClick={() => setShowNotifDropdown(false)} className="cursor-pointer" style={{ color: '#94A3B8' }}>
                        <X size={14} />
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="py-10 text-center">
                          <CheckCircle2 size={28} className="mx-auto mb-2" style={{ color: '#CBD5E1' }} />
                          <p className="text-xs" style={{ color: '#94A3B8' }}>Sin notificaciones</p>
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className="px-4 py-3 flex gap-3 items-start"
                            style={{
                              borderBottom: '1px solid #F1F5F9',
                              backgroundColor: n.leida ? '#FFFFFF' : '#F0F9FF',
                            }}
                          >
                            <div
                              className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
                              style={{ backgroundColor: n.tipo === 'nomina' ? '#DBEAFE' : n.tipo === 'formacion' ? '#F0FDFA' : n.tipo === 'documento' ? '#FEF3C7' : '#D1FAE5' }}
                            >
                              {n.tipo === 'nomina'
                                ? <Zap size={12} style={{ color: '#1D4ED8' }} />
                                : n.tipo === 'formacion'
                                ? <GraduationCap size={12} style={{ color: '#0D9488' }} />
                                : n.tipo === 'documento'
                                ? <FileText size={12} style={{ color: '#B45309' }} />
                                : <ShieldCheck size={12} style={{ color: '#065F46' }} />
                              }
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-semibold truncate" style={{ color: '#0F172A' }}>{n.titulo}</p>
                              <p className="text-xs mt-0.5 line-clamp-2" style={{ color: '#64748B' }}>{n.descripcion}</p>
                              <p className="text-[10px] mt-1" style={{ color: '#94A3B8' }}>
                                {new Date(n.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </p>
                            </div>
                            {!n.leida && (
                              <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5" style={{ backgroundColor: theme.accent }} />
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="text-right hidden md:block">
              <p className="text-white text-xs font-medium truncate max-w-[140px]">{email || 'empleado@empresa.com'}</p>
              <p className="text-white/60 text-xs">Empleado</p>
            </div>
            <button
              onClick={() => setShowChangePassword(true)}
              className="flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-all duration-300 flex-shrink-0"
              style={{ backgroundColor: 'rgba(255,255,255,0.15)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)' }}
            >
              <KeyRound size={13} />
              <span className="hidden lg:inline">Cambiar Contrasena</span>
            </button>
            <button
              onClick={() => setShowChangePin(true)}
              className="flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-all duration-300 flex-shrink-0"
              style={{ backgroundColor: 'rgba(255,255,255,0.15)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)' }}
            >
              <Hash size={13} />
              <span className="hidden lg:inline">Cambiar PIN</span>
            </button>
            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-all duration-300 flex-shrink-0"
              style={{ backgroundColor: 'rgba(255,255,255,0.15)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.2)' }}
            >
              <LogOut size={13} />
              <span className="hidden sm:inline">Cerrar Sesion</span>
            </button>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 sm:pb-8">
        {/* Welcome */}
        <div className="mb-5 sm:mb-6 flex items-start justify-between">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
              Bienvenido, {currentUserNombre || email.split('@')[0]}
            </h2>
            <p className="mt-1 text-sm" style={{ color: theme.textSecondary }}>
              Resumen de tus recursos y solicitudes
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="https://aulavitaly.com/login/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-200 hover:brightness-105"
              style={{ backgroundColor: '#D1FAE5', color: '#047857', border: '1px solid #A7F3D0' }}
              title="Abrir Aula Vitaly"
            >
              <GraduationCap size={13} />
              Aula Vitaly
            </a>
            {isAdmin && (
              <div
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: theme.primaryLight, color: theme.primary, border: `1px solid ${theme.border}` }}
              >
                <Shield size={12} />
                Vista de admin
              </div>
            )}
          </div>
        </div>

        {/* Ayuda button above tabs */}
        <div className="mb-3">
          <button
            onClick={() => handleTabClick('ayuda')}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all duration-200"
            style={{
              backgroundColor: activeTab === 'ayuda' ? '#374151' : '#000000',
              color: '#FFFFFF',
              boxShadow: activeTab === 'ayuda' ? '0 2px 10px rgba(0,0,0,0.5)' : '0 1px 4px rgba(0,0,0,0.3)',
            }}
          >
            <HelpCircle size={15} />
            <span>Ayuda</span>
          </button>
        </div>

        {/* Tab Navigation — hidden on mobile, replaced by fixed bottom bar */}
        <div
          className="hidden sm:flex gap-1 p-1 rounded-xl mb-6 sm:mb-8 overflow-x-auto"
          style={{
            backgroundColor: theme.bgCard,
            border: `1px solid ${theme.border}`,
          }}
        >
          {tabs.map((tab) => {
            const TabIcon = tab.icon;
            const isActive = activeTab === tab.id;
            const badge = tabBadges[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                className="relative flex-shrink-0 sm:flex-1 flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-all duration-300 cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: isActive ? theme.primary : 'transparent',
                  color: isActive ? '#FFFFFF' : theme.textSecondary,
                  boxShadow: isActive ? `0 2px 8px ${theme.primary}30` : 'none',
                }}
              >
                <TabIcon size={15} />
                <span>{tab.label}</span>
                {badge > 0 && (
                  <span
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center text-white text-[10px] font-bold rounded-full px-1 animate-pulse"
                    style={{ backgroundColor: '#EF4444', border: '1.5px solid #FFFFFF', zIndex: 10 }}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {activeTab === 'resumen' && (
          <div className="flex flex-col gap-6">

            {/* Fila 1: Calidad · Dispositivos · Vehículo Fichado */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <CalidadDocsCard theme={theme} societyId={theme.id} mini />
              <DevicesCard theme={theme} userId={currentUserId} />
              <VehicleCard vehicle={assignedVehicle} />
            </div>

            {/* Fila 2: Documentos PRL (ancho completo, cards por sociedad dentro) */}
            <div>
              <PrevencionDocsCard theme={theme} userEmail={email} fullWidth onSeeAll={() => setActiveTab('prevencion')} userId={currentUserId} />
            </div>

            {/* Fila 3: Modales / documentos adicionales */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
              <DocumentsCard theme={theme} userEmail={email} userId={currentUserId} societyId={theme.id} />
            </div>

          </div>
        )}

        {activeTab === 'nominas' && (
          <MisNominasView theme={theme} userId={currentUserId} />
        )}

        {activeTab === 'prevencion' && (
          <PrevencionDocsFullView theme={theme} userId={currentUserId} />
        )}

        {activeTab === 'misdocumentos' && (
          <div className="grid gap-6">
            <DocumentsCard theme={theme} userEmail={email} userId={currentUserId} societyId={theme.id} fullView />
          </div>
        )}

        {activeTab === 'calidad' && (
          <div className="grid gap-6">
            <CalidadDocsCard theme={theme} societyId={theme.id} />
          </div>
        )}

        {activeTab === 'formacion' && (
          <div>
            {/* Sub-tab navigation */}
            <div
              className="flex gap-1 p-1 rounded-xl mb-6"
              style={{
                backgroundColor: theme.bgCard,
                border: `1px solid ${theme.border}`,
              }}
            >
              <button
                onClick={() => setFormacionSubTab('moodle')}
                className="flex-1 min-w-0 flex items-center justify-center gap-1 sm:gap-2 px-2 sm:px-4 py-2.5 rounded-lg text-[11px] sm:text-sm font-medium text-center transition-all duration-300 cursor-pointer"
                style={{
                  backgroundColor: formacionSubTab === 'moodle' ? theme.primary : 'transparent',
                  color: formacionSubTab === 'moodle' ? '#FFFFFF' : theme.textSecondary,
                  boxShadow: formacionSubTab === 'moodle' ? `0 2px 8px ${theme.primary}30` : 'none',
                }}
              >
                <BookOpen size={15} />
                <span>E-Learning</span>
              </button>
              <button
                onClick={() => setFormacionSubTab('examenes')}
                className="flex-1 min-w-0 flex items-center justify-center gap-1 sm:gap-2 px-2 sm:px-4 py-2.5 rounded-lg text-[11px] sm:text-sm font-medium text-center transition-all duration-300 cursor-pointer"
                style={{
                  backgroundColor: formacionSubTab === 'examenes' ? theme.primary : 'transparent',
                  color: formacionSubTab === 'examenes' ? '#FFFFFF' : theme.textSecondary,
                  boxShadow: formacionSubTab === 'examenes' ? `0 2px 8px ${theme.primary}30` : 'none',
                }}
              >
                <ClipboardCheck size={15} />
                <span>Mis Examenes</span>
              </button>
              <button
                onClick={() => setFormacionSubTab('certificados')}
                className="flex-1 min-w-0 flex items-center justify-center gap-1 sm:gap-2 px-2 sm:px-4 py-2.5 rounded-lg text-[11px] sm:text-sm font-medium text-center transition-all duration-300 cursor-pointer"
                style={{
                  backgroundColor: formacionSubTab === 'certificados' ? theme.primary : 'transparent',
                  color: formacionSubTab === 'certificados' ? '#FFFFFF' : theme.textSecondary,
                  boxShadow: formacionSubTab === 'certificados' ? `0 2px 8px ${theme.primary}30` : 'none',
                }}
              >
                <Award size={15} />
                <span>Mis Certificados</span>
              </button>
            </div>

            {/* Sub-tab content */}
            {formacionSubTab === 'moodle' && (
              <MoodleCursosEmpleado theme={theme} onOpenExams={() => { setFormacionSubTab('examenes'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            )}
            {formacionSubTab === 'examenes' && (
              <ExamsCard exams={exams} theme={theme} />
            )}
            {formacionSubTab === 'certificados' && (
              <CertificatesCard certificates={certificates} theme={theme} userId={currentUserId} />
            )}
          </div>
        )}

        {activeTab === 'incidencias' && currentUserId && (
          <IncidenciasModule
            currentUserId={currentUserId}
            currentUserNombre={currentUserNombre || email}
            currentUserRole="employee"
          />
        )}

        {activeTab === 'fichajes' && (
          <MisFichajesView theme={theme} userId={currentUserId} />
        )}

        {activeTab === 'vacaciones' && (
          <VacationsModule role="employee" />
        )}

        {activeTab === 'ayuda' && (
          <HelpPanel currentProfileName="Empleado" accentColor={theme.primary} />
        )}
      </main>

        {/* Fixed bottom tab bar — mobile only */}
        <nav
          className="sm:hidden fixed bottom-0 left-0 right-0 z-50 flex items-stretch overflow-x-auto"
          style={{
            backgroundColor: theme.bgCard,
            borderTop: `1px solid ${theme.border}`,
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            boxShadow: '0 -4px 20px rgba(0,0,0,0.08)',
          }}
          aria-label="Navegación principal"
        >
          {tabs.map((tab) => {
            const TabIcon = tab.icon;
            const isActive = activeTab === tab.id;
            const badge = tabBadges[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                className="relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2 flex-shrink-0 cursor-pointer transition-colors"
                style={{
                  color: isActive ? theme.primary : theme.textSecondary,
                }}
                aria-label={tab.label}
                aria-current={isActive ? 'page' : undefined}
              >
                <TabIcon size={20} />
                <span className="text-[9px] font-medium leading-none truncate max-w-full px-0.5">{tab.label}</span>
                {badge > 0 && (
                  <span
                    className="absolute top-1 right-1 min-w-[16px] h-[16px] flex items-center justify-center text-white text-[9px] font-bold rounded-full px-1"
                    style={{ backgroundColor: '#EF4444', border: '1.5px solid #FFFFFF' }}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
  );
}
