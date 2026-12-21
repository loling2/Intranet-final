import { useState } from 'react';
import { Award, Download, AlertTriangle, Search, Loader2 } from 'lucide-react';
import { SocietyTheme } from './themes';
import { Certificate } from './mockData';
import { supabase } from './supabaseClient';
import { generateCertificatePDF } from './lib/certificate';
import { getSocietyLogoDataUrl } from './lib/societyLogos';

interface Props {
  certificates: Certificate[];
  theme: SocietyTheme;
  userId?: string | null;
}

const categoryColors: Record<string, { bg: string; text: string; border: string }> = {
  Seguridad: { bg: '#FEF2F2', text: '#DC2626', border: '#FECACA' },
  Informatica: { bg: '#EFF6FF', text: '#2563EB', border: '#BFDBFE' },
  Gestion: { bg: '#F0FDF4', text: '#16A34A', border: '#BBF7D0' },
  Habilidades: { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A' },
  Legal: { bg: '#F5F3FF', text: '#7C3AED', border: '#DDD6FE' },
};

interface CertificadoEncontrado {
  nombre_empleado: string;
  dni: string | null;
  nombre_curso: string | null;
  duracion_curso: string | null;
  fecha_emision: string;
  codigo: string;
  puntuacion: number | null;
  sociedad_nombre: string | null;
  id_sociedad: string | null;
  curso_id: string | null;
  contenidos: string | null;
}

export default function CertificatesCard({ certificates, theme, userId }: Props) {
  const [downloadError, setDownloadError] = useState('');
  const [codigoBuscado, setCodigoBuscado] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [certificadoEncontrado, setCertificadoEncontrado] = useState<CertificadoEncontrado | null>(null);
  const [busquedaError, setBusquedaError] = useState('');

  const handleBuscarCsv = async () => {
    setBusquedaError('');
    setCertificadoEncontrado(null);
    if (!codigoBuscado.trim()) {
      setBusquedaError('Introduce un codigo CSV para buscar.');
      return;
    }
    setBuscando(true);
    const { data, error } = await supabase.rpc('buscar_certificado_por_csv', { p_codigo: codigoBuscado.trim() });
    setBuscando(false);
    if (error) {
      setBusquedaError('No se pudo realizar la busqueda. Inténtalo de nuevo.');
      return;
    }
    const resultado = (data ?? []).at(0) as CertificadoEncontrado | undefined;
    if (!resultado) {
      setBusquedaError('El certificado no existe.');
      return;
    }
    setCertificadoEncontrado(resultado);
  };

  const handleDescargarEncontrado = async (resultado: CertificadoEncontrado) => {
    setBusquedaError('');
    try {
      const customTopics = (resultado.contenidos ?? '').split(/\r?\n/).map((topic) => topic.trim()).filter(Boolean);
      let topics = customTopics;
      if (topics.length === 0 && resultado.curso_id) {
        const { data: mods } = await supabase.from('moodle_modulos').select('titulo').eq('curso_id', resultado.curso_id).order('orden', { ascending: true });
        topics = (mods ?? []).map((mod: { titulo: string }) => mod.titulo).filter(Boolean);
      }
      let logoDataUrl: string | null = null;
      if (resultado.id_sociedad) {
        logoDataUrl = await getSocietyLogoDataUrl(resultado.id_sociedad);
      }
      generateCertificatePDF({
        nombreEmpleado: resultado.nombre_empleado,
        dniEmpleado: resultado.dni,
        nombreCurso: resultado.nombre_curso ?? 'Curso',
        duracionCurso: resultado.duracion_curso,
        fechaAprobacion: resultado.fecha_emision,
        puntuacion: resultado.puntuacion ?? 100,
        temas: topics,
        nombreEmpresa: resultado.sociedad_nombre ?? 'Empresa',
        logoDataUrl,
        codigoVerificacion: resultado.codigo,
      });
    } catch {
      setBusquedaError('No se pudo preparar el diploma. Inténtalo de nuevo.');
    }
  };

  const handleDownload = async (cert: Certificate) => {
    setDownloadError('');
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        setDownloadError('No se pudo identificar al empleado.');
        return;
      }
      const targetUserId = userId ?? user.id;
      const { data: emp, error: empError } = await supabase.from('empleados').select('nombre, dni, id_sociedad').eq('user_id', targetUserId).maybeSingle();
      if (empError) throw empError;
      const { data: certRow, error: certError } = await supabase
        .from('certificados_examenes')
        .select('examen_id, codigo_verificacion')
        .eq('usuario_id', targetUserId)
        .eq('id', cert.id)
        .maybeSingle();
      if (certError) throw certError;
      if (!certRow) {
        setDownloadError('No se pudo encontrar este certificado para el empleado seleccionado.');
        return;
      }
      if (!certRow.examen_id) {
        setDownloadError('Este certificado no tiene un examen asociado.');
        return;
      }
      const { data: curso, error: cursoError } = await supabase
        .from('moodle_cursos')
        .select('id, nombre, duracion_estimada, certificado_contenidos')
        .eq('examen_id', certRow.examen_id)
        .maybeSingle();
      if (cursoError) throw cursoError;
      if (!curso) {
        setDownloadError('Este certificado no está vinculado a un curso disponible.');
        return;
      }
      const { data: mods, error: modsError } = await supabase.from('moodle_modulos').select('titulo').eq('curso_id', curso.id).order('orden', { ascending: true });
      if (modsError) throw modsError;
      const customTopics = (curso.certificado_contenidos ?? '').split(/\r?\n/).map((topic: string) => topic.trim()).filter(Boolean);
      const topics = customTopics.length > 0 ? customTopics : (mods ?? []).map((mod: { titulo: string }) => mod.titulo).filter(Boolean);
      let nombreEmpresa = 'Empresa';
      let logoDataUrl: string | null = null;
      if (emp?.id_sociedad) {
        const [{ data: society, error: societyError }, societyLogo] = await Promise.all([
          supabase.from('sociedades').select('nombre').eq('id', emp.id_sociedad).maybeSingle(),
          getSocietyLogoDataUrl(emp.id_sociedad),
        ]);
        if (societyError) throw societyError;
        nombreEmpresa = society?.nombre ?? nombreEmpresa;
        logoDataUrl = societyLogo;
      }
      const codigoVerificacion = certRow.codigo_verificacion ?? cert.code;
      generateCertificatePDF({
        nombreEmpleado: emp?.nombre ?? 'Empleado',
        dniEmpleado: emp?.dni ?? null,
        nombreCurso: curso.nombre,
        duracionCurso: curso.duracion_estimada,
        fechaAprobacion: cert.date,
        puntuacion: 100,
        temas: topics,
        nombreEmpresa,
        logoDataUrl,
        codigoVerificacion,
      });
    } catch {
      setDownloadError('No se pudo preparar el diploma. Inténtalo de nuevo.');
    }
  };
  const isExpiringSoon = (expiryDate: string) => {
    const expiry = new Date(expiryDate);
    const now = new Date();
    const diffDays = (expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= 90 && diffDays > 0;
  };

  const isExpired = (expiryDate: string) => {
    return new Date(expiryDate) < new Date();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ backgroundColor: `${theme.primary}12` }}
          >
            <Award size={20} style={{ color: theme.primary }} />
          </div>
          <div>
            <h3 className="font-semibold text-sm" style={{ color: theme.textPrimary }}>
              Mis Certificados
            </h3>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {certificates.length} certificados obtenidos
            </p>
          </div>
        </div>
      </div>

      {downloadError && (
        <div className="mb-4 flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
          <AlertTriangle size={14} style={{ color: '#DC2626' }} />
          <p className="text-xs" style={{ color: '#B91C1C' }}>{downloadError}</p>
        </div>
      )}

      {/* Buscador por codigo CSV */}
      <div className="mb-6 rounded-2xl p-4" style={{ backgroundColor: theme.bgCard, border: `1px solid ${theme.border}` }}>
        <div className="flex items-center gap-2 mb-3">
          <Search size={15} style={{ color: theme.primary }} />
          <h4 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>Buscar certificado por codigo CSV</h4>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={codigoBuscado}
            onChange={(event) => setCodigoBuscado(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void handleBuscarCsv(); }}
            placeholder="CSV-XXXXXXXXXXXXXXXXXXXXXXXXXX"
            className="flex-1 px-3 py-2 rounded-xl text-xs font-mono outline-none"
            style={{ border: `1px solid ${theme.border}`, color: theme.textPrimary, backgroundColor: theme.bg }}
          />
          <button
            onClick={() => void handleBuscarCsv()}
            disabled={buscando}
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all duration-200 disabled:opacity-60"
            style={{ backgroundColor: theme.primary, color: '#FFFFFF' }}
          >
            {buscando ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            Buscar
          </button>
        </div>
        {busquedaError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>
            <AlertTriangle size={13} style={{ color: '#DC2626' }} />
            <p className="text-xs" style={{ color: '#B91C1C' }}>{busquedaError}</p>
          </div>
        )}
        {certificadoEncontrado && (
          <div className="mt-3 rounded-xl p-4" style={{ backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Award size={16} style={{ color: '#16A34A' }} />
                  <p className="text-sm font-semibold" style={{ color: '#0F172A' }}>{certificadoEncontrado.nombre_empleado}</p>
                </div>
                <p className="text-xs mt-1" style={{ color: '#475569' }}>{certificadoEncontrado.nombre_curso ?? 'Curso no disponible'}</p>
                <p className="text-xs mt-0.5" style={{ color: '#64748B' }}>
                  Emitido el {new Date(certificadoEncontrado.fecha_emision).toLocaleDateString('es-ES')} · Codigo {certificadoEncontrado.codigo}
                </p>
              </div>
              <button
                onClick={() => void handleDescargarEncontrado(certificadoEncontrado)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-200 flex-shrink-0"
                style={{ backgroundColor: '#0D9488', color: '#FFFFFF' }}
              >
                <Download size={12} />
                Descargar certificado
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {certificates.map((cert) => {
          const catStyle = categoryColors[cert.category] ?? categoryColors.Habilidades;
          const expired = isExpired(cert.expiryDate);
          const expiring = isExpiringSoon(cert.expiryDate);

          return (
            <div
              key={cert.id}
              className="rounded-2xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:-translate-y-0.5 group"
              style={{
                backgroundColor: theme.bgCard,
                border: `1px solid ${expired ? '#FECACA' : expiring ? '#FDE68A' : theme.border}`,
              }}
            >
              {/* Diploma Top Band */}
              <div
                className="h-2 transition-all duration-300"
                style={{
                  background: expired
                    ? 'linear-gradient(90deg, #EF4444, #DC2626)'
                    : expiring
                    ? 'linear-gradient(90deg, #F59E0B, #D97706)'
                    : `linear-gradient(90deg, ${theme.gradientFrom}, ${theme.gradientTo})`,
                }}
              />

              <div className="p-5">
                {/* Category Badge */}
                <div className="flex items-center justify-between mb-4">
                  <span
                    className="text-xs font-medium px-2.5 py-1 rounded-md"
                    style={{
                      backgroundColor: catStyle.bg,
                      color: catStyle.text,
                      border: `1px solid ${catStyle.border}`,
                    }}
                  >
                    {cert.category}
                  </span>
                  {expired && (
                    <div className="flex items-center gap-1 text-xs font-medium text-red-500">
                      <AlertTriangle size={12} />
                      Expirado
                    </div>
                  )}
                  {expiring && !expired && (
                    <div className="flex items-center gap-1 text-xs font-medium text-amber-600">
                      <AlertTriangle size={12} />
                      Por expirar
                    </div>
                  )}
                </div>

                {/* Diploma Icon */}
                <div className="flex justify-center mb-4">
                  <div
                    className="w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300 group-hover:scale-110"
                    style={{
                      background: expired
                        ? 'linear-gradient(135deg, #FEE2E2, #FECACA)'
                        : `linear-gradient(135deg, ${theme.primaryLight}, ${theme.primary}20)`,
                      border: `2px solid ${expired ? '#FECACA' : theme.border}`,
                    }}
                  >
                    <Award
                      size={28}
                      style={{ color: expired ? '#DC2626' : theme.primary }}
                    />
                  </div>
                </div>

                {/* Title */}
                <h4
                  className="text-sm font-semibold text-center mb-1 leading-tight"
                  style={{ color: theme.textPrimary }}
                >
                  {cert.title}
                </h4>
                <p
                  className="text-xs text-center mb-4"
                  style={{ color: theme.textSecondary }}
                >
                  {cert.issuer}
                </p>

                {/* Details */}
                <div
                  className="space-y-1.5 mb-4 pt-3"
                  style={{ borderTop: `1px solid ${theme.border}` }}
                >
                  <div className="flex justify-between">
                    <span className="text-xs" style={{ color: theme.textSecondary }}>
                      Expedicion
                    </span>
                    <span className="text-xs font-medium" style={{ color: theme.textPrimary }}>
                      {cert.date}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs" style={{ color: theme.textSecondary }}>
                      Expiracion
                    </span>
                    <span
                      className="text-xs font-medium"
                      style={{ color: expired ? '#DC2626' : expiring ? '#D97706' : theme.textPrimary }}
                    >
                      {cert.expiryDate}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs" style={{ color: theme.textSecondary }}>
                      Codigo
                    </span>
                    <span
                      className="text-xs font-mono font-medium"
                      style={{ color: theme.primary }}
                    >
                      {cert.code}
                    </span>
                  </div>
                </div>

                {/* Download */}
                <button
                  onClick={() => handleDownload(cert)}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-medium transition-all duration-200 cursor-pointer"
                  style={{
                    backgroundColor: expired ? '#FEF2F2' : theme.primaryLight,
                    color: expired ? '#DC2626' : theme.primary,
                    border: `1px solid ${expired ? '#FECACA' : theme.border}`,
                  }}
                >
                  <Download size={12} />
                  {expired ? 'Renovar certificado' : 'Descargar diploma'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
