import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ambulance,
  Building2,
  ChevronLeft,
  Clock,
  FileText,
  HeartPulse,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Save,
  Search,
  RotateCcw,
  StickyNote,
  ToggleLeft,
  ToggleRight,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import ProfileSwitcher, { type ProfileOption } from './ProfileSwitcher';
import ChangePasswordModal from './ChangePasswordModal';
import SocietySwitcher from '../SocietySwitcher';
import { jsPDF } from 'jspdf';
import CrmResidenciasSeguimientoModule, { type SeguimientoResidenteOption } from './CrmResidenciasSeguimientoModule';
import CrmResidenciasPanelModule from './CrmResidenciasPanelModule';
import CrmResidenciasPermisosModule from './CrmResidenciasPermisosModule';
import CrmResidenciasActasModule from './CrmResidenciasActasModule';
import CrmResidenciasCalendarioModule from './CrmResidenciasCalendarioModule';
import CrmResidenciasDocumentosModule from './CrmResidenciasDocumentosModule';
import CrmResidenciasEstadisticasModule from './CrmResidenciasEstadisticasModule';
import CrmResidenciasTratamientosModule from './CrmResidenciasTratamientosModule';
import HelpPanel from './HelpPanel';
import CrmResidenciasLogsModule from './CrmResidenciasLogsModule';

interface CrmResidenciasPestana {
  id: string;
  clave: string;
  nombre: string;
  seccion: string;
  orden: number;
}

interface Residente {
  id: string;
  centro_id: string | null;
  nombre: string;
  apellidos: string;
  codigo: string | null;
  dni: string | null;
  numero_seguridad_social: string | null;
  cip_aut: string | null;
  tipologia: string | null;
  estado_civil: string | null;
  lugar_nacimiento: string | null;
  sexo: string | null;
  fecha_nacimiento: string | null;
  habitacion: string | null;
  cama: string | null;
  fecha_ingreso: string | null;
  activo: boolean;
  borrado_at: string | null;
}

interface Centro { id: string; nombre: string; }

type FieldType = 'text' | 'textarea' | 'date' | 'number' | 'checkbox' | 'datetime-local' | 'select';

interface SelectOption {
  value: string;
  label: string;
}

interface FieldDef {
  key: string;
  label: string;
  type?: FieldType;
  required?: boolean;
  placeholder?: string;
  options?: SelectOption[];
}

interface RecordDefinition {
  table: string;
  fields: FieldDef[];
  singleton?: boolean;
  fixed?: Record<string, unknown>;
}

interface CrmResidenciasPanelProps {
  email: string;
  onLogout: () => void;
  onNavigateEmployee?: () => void;
  availableProfiles?: ProfileOption[];
  onNavigateProfile?: (view: string) => void;
}

const SECTION_LABELS: Record<string, string> = {
  general: 'Expediente General',
  medico: 'Área Médica',
  enfermeria: 'Enfermería y Cuidados',
  profesionales: 'Áreas Profesionales',
  interdisciplinar: 'Trabajo Interdisciplinar',
};

const SECTION_ORDER = ['general', 'medico', 'enfermeria', 'profesionales', 'interdisciplinar'] as const;
type CrmSection = typeof SECTION_ORDER[number];
type ResidenciasPanelTab = 'residentes' | 'incidencias' | 'actividades' | 'actas' | 'tratamientos' | 'estadisticas' | 'calendario' | 'ayuda' | 'permisos' | 'logs';
type ResidentStatus = 'activos' | 'inactivos' | 'borrados';
type ResidenciasAction = 'view' | 'create' | 'edit' | 'delete';
type ResidenciasPermission = Record<ResidenciasAction, boolean>;

const PERMISSION_ACTIONS: Record<ResidenciasAction, string> = { view: 'ver', create: 'crear', edit: 'editar', delete: 'borrar' };
const PERMISOS_MANAGER_ROLES = ['admin', 'rrhh', 'supervisor', 'coordinador'];
const EMPTY_PANEL_PERMISSION: ResidenciasPermission = { view: false, create: false, edit: false, delete: false };
const PANEL_TAB_PERMISSION_CLAVES = ['incidencias', 'actividades', 'actas', 'tratamientos'];
const RESIDENTS_PER_PAGE = 15;

const text = (key: string, label: string, required = false, placeholder?: string): FieldDef => ({ key, label, required, placeholder });
const select = (key: string, label: string, options: SelectOption[]): FieldDef => ({ key, label, type: 'select', options });
const areaText = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'textarea', required });
const date = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'date', required });
const dateTime = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'datetime-local', required });
const number = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'number', required });
const check = (key: string, label: string): FieldDef => ({ key, label, type: 'checkbox' });

function definitionForTab(key: string): RecordDefinition | null {
  const observations = (area: string): RecordDefinition => ({
    table: 'crm_residencias_observaciones',
    fixed: { seccion: area },
    fields: [areaText('texto', 'Información y observaciones', true)],
  });
  const valoraciones = (area: string): RecordDefinition => ({
    table: 'crm_residencias_valoraciones',
    fixed: { area },
    fields: [date('fecha', 'Fecha', true), text('tipo_escala', 'Escala o valoración', true), number('puntuacion', 'Puntuación'), areaText('resultado', 'Resultado'), areaText('observaciones', 'Observaciones')],
  });
  const seguimientos = (area: string): RecordDefinition => ({
    table: 'crm_residencias_seguimientos',
    fixed: { area },
    fields: [dateTime('fecha', 'Fecha y hora'), text('tipo_seguimiento', 'Tipo de seguimiento'), areaText('contenido', 'Evolución y seguimiento', true), check('comunicar_a_familia', 'Comunicar a la familia'), areaText('observaciones', 'Observaciones')],
  });

  switch (key) {
    case 'contactos':
      return { table: 'crm_residencias_contactos', fields: [text('nombre', 'Nombre', true), text('numero_identificacion', 'Documento de identidad'), date('fecha_nacimiento', 'Fecha de nacimiento'), text('sexo', 'Sexo'), number('edad', 'Edad'), text('parentesco', 'Parentesco'), check('es_curador', 'Curador'), check('es_tutor', 'Tutor'), text('profesion', 'Profesión'), text('situacion_laboral', 'Situación laboral'), check('es_principal', 'Contacto principal'), areaText('observaciones', 'Observaciones')] };
    case 'evolucion_temporal':
    case 'estancias_unidades':
      return { table: 'crm_residencias_estancias', fields: [date('fecha', 'Fecha', true), text('estado', 'Estado', true), text('motivo', 'Motivo'), date('fecha_fin', 'Fecha de finalización'), areaText('observaciones', 'Observaciones')] };
    case 'productos':
    case 'enseres':
      return { table: 'crm_residencias_enseres', fields: [date('fecha', 'Fecha', true), text('articulo', 'Artículo o producto', true), number('cantidad_entrada', 'Cantidad de entrada'), number('cantidad_salida', 'Cantidad de salida'), text('firma_tipo', 'Firmado por'), text('motivo_salida', 'Motivo de salida'), check('foto_verificada', 'Foto verificada'), areaText('observaciones', 'Observaciones'), areaText('observaciones_familia', 'Observaciones de la familia')] };
    case 'datos_adicionales':
      return { singleton: true, table: 'crm_residencias_datos_adicionales', fields: [text('tipo_estancia', 'Tipo de estancia'), text('estancia', 'Estancia o régimen'), text('tipo', 'Tipo de residente'), number('edad_al_ingreso', 'Edad al ingreso'), text('tiempo_estancia', 'Tiempo de estancia'), text('avalista', 'Avalista'), text('pagador', 'Pagador'), text('firmante', 'Firmante'), text('representante_legal', 'Representante legal'), text('grupo', 'Grupo'), check('acepta_politica_lopd', 'Acepta política de protección de datos'), check('residencia_en_extranjero', 'Residencia en el extranjero'), text('seguro_privado', 'Seguro privado'), text('seguro_accidentes', 'Seguro de accidentes'), text('poliza_decesos', 'Póliza de decesos'), text('compania_decesos', 'Compañía de decesos'), text('tomador_decesos', 'Tomador de decesos'), text('direccion_decesos', 'Dirección de decesos'), text('telefono_decesos', 'Teléfono de decesos'), text('numero_nicho', 'Número de nicho'), text('lugar_cementerio', 'Cementerio'), text('ciudad_cementerio', 'Ciudad del cementerio'), text('provincia_cementerio', 'Provincia del cementerio'), check('voluntades_escritas', 'Voluntades anticipadas por escrito'), text('registro_nacional', 'Registro nacional'), text('registro_autonomico', 'Registro autonómico'), text('tanatorio', 'Tanatorio'), areaText('observaciones', 'Observaciones')] };
    case 'documentos':
      return { table: 'crm_residencias_documentos', fields: [text('categoria', 'Categoría', true), text('nombre_archivo', 'Nombre del documento', true), text('tipo_mime', 'Tipo de archivo'), date('fecha_documento', 'Fecha del documento'), text('storage_path', 'Ubicación del archivo'), areaText('observaciones', 'Observaciones')] };
    case 'informes':
    case 'antecedentes':
    case 'informe_medico':
    case 'datos_medicos':
    case 'pruebas_diagnosticas':
      return { table: 'crm_residencias_informes_medicos', fields: [date('fecha', 'Fecha', true), text('medico', 'Profesional responsable'), text('familiar', 'Familiar informado'), areaText('patologias', 'Patologías'), areaText('alergias', 'Alergias'), areaText('antecedentes', 'Antecedentes'), areaText('medicacion_actual', 'Medicación actual'), areaText('dieta', 'Dieta'), areaText('estado_actual', 'Estado actual'), areaText('pruebas_diagnosticas', 'Pruebas diagnósticas'), areaText('observaciones', 'Observaciones')] };
    case 'tratamientos':
      return { table: 'crm_residencias_tratamientos', fields: [dateTime('fecha_inicio', 'Inicio del tratamiento', true), dateTime('fecha_fin', 'Fin del tratamiento'), text('descripcion', 'Tratamiento o medicamento', true), text('principio_activo', 'Principio activo'), text('via_administracion', 'Vía de administración'), text('unidades', 'Unidades o presentación'), text('pauta_especial', 'Pauta y horarios'), check('sin_stock', 'Sin stock'), text('indicacion', 'Indicación'), check('activo', 'Tratamiento activo'), areaText('observaciones', 'Observaciones')] };
    case 'sujeciones':
    case 'revision_sujeciones':
      return { table: 'crm_residencias_sujeciones', fields: [date('desde_fecha', 'Desde', true), date('hasta_fecha', 'Hasta'), text('tipo_sujecion', 'Tipo de sujeción', true), areaText('medidas_previas', 'Medidas previas'), areaText('medidas_retirada', 'Medidas para retirada'), check('es_autorizacion_judicial', 'Autorización judicial'), text('motivo', 'Motivo'), text('pautada_por', 'Pautada por'), check('consentimiento_familiar', 'Consentimiento familiar'), date('fecha_consentimiento', 'Fecha del consentimiento'), areaText('observaciones', 'Observaciones')] };
    case 'escalas_medicas':
    case 'valoraciones_medicas':
      return valoraciones('medica');
    case 'escalas_enfermeria':
    case 'valoraciones_enfermeria':
      return valoraciones('enfermeria');
    case 'valoraciones_unificadas':
      return valoraciones('interdisciplinar');
    case 'seguimiento_medico':
      return seguimientos('medica');
    case 'seguimiento_enfermeria':
      return seguimientos('enfermeria');
    case 'controles':
      return { table: 'crm_residencias_controles', fields: [dateTime('fecha_hora', 'Fecha y hora'), text('tipo_control', 'Tipo de control', true), number('valor_numerico', 'Valor principal'), number('valor_secundario', 'Valor secundario'), text('unidad', 'Unidad'), text('valor_texto', 'Valor textual'), areaText('observaciones', 'Observaciones')] };
    case 'valoracion_cuidados':
      return { table: 'crm_residencias_cuidados', fields: [date('fecha', 'Fecha', true), text('tipo', 'Tipo de cuidado', true), areaText('descripcion', 'Descripción', true), text('prioridad', 'Prioridad'), text('estado', 'Estado'), text('responsable_area', 'Área responsable'), areaText('observaciones', 'Observaciones')] };
    case 'actividades_enfermeria':
      return { table: 'crm_residencias_actividades', fixed: { area: 'enfermeria' }, fields: [dateTime('fecha', 'Fecha y hora'), text('tipo_actividad', 'Tipo de actividad', true), areaText('descripcion', 'Descripción', true), text('estado', 'Estado'), areaText('observaciones', 'Observaciones')] };
    case 'reuniones':
    case 'plan_atencion':
      return { table: 'crm_residencias_reuniones', fields: [text('tipo_reunion', 'Tipo de reunión'), text('numero_reunion', 'Número de reunión'), dateTime('fecha', 'Fecha y hora'), text('plan_tipo', 'Tipo de plan'), date('fecha_plan_anterior', 'Plan anterior'), date('fecha_revision', 'Próxima revisión'), areaText('vision_global', 'Visión global'), areaText('plan_atencion', 'Plan de atención'), areaText('acuerdos', 'Acuerdos'), areaText('comunicaciones', 'Comunicaciones'), areaText('pruebas_diagnosticas', 'Pruebas diagnósticas'), areaText('revision_sujeciones', 'Revisión de sujeciones'), areaText('observaciones', 'Observaciones')] };
    case 'comunicaciones':
      return observations('comunicaciones');
    case 'incidencias':
      return { table: 'crm_residencias_incidencias', fields: [dateTime('fecha', 'Fecha y hora'), text('tipo', 'Tipo de incidencia', true), text('gravedad', 'Gravedad'), areaText('descripcion', 'Descripción', true), areaText('actuaciones', 'Actuaciones realizadas'), text('estado', 'Estado'), dateTime('fecha_cierre', 'Fecha de cierre'), areaText('observaciones', 'Observaciones')] };
    default:
      if (['trabajo_social', 'psicologia', 'animacion_sociocultural', 'fisioterapia', 'dietetica', 'terapia_ocupacional', 'supervision', 'auxiliar', 'direccion', 'atencion_espiritual', 'pedagogia', 'podologia', 'educacion', 'logopedia', 'psiquiatria', 'administracion', 'recepcion', 'informes_enfermeria'].includes(key)) return observations(key);
      return null;
  }
}

function emptyValue(field: FieldDef): string | number | boolean {
  if (field.type === 'number') return '';
  if (field.type === 'checkbox') return false;
  return '';
}

function formatInputValue(value: unknown, field: FieldDef): string | number | boolean {
  if (field.type === 'checkbox') return Boolean(value);
  if (value == null) return emptyValue(field);
  if (field.type === 'datetime-local') return String(value).slice(0, 16);
  return value as string | number;
}

function RecordModule({ residentId, tab, canEdit }: { residentId: string; tab: CrmResidenciasPestana; canEdit: boolean }) {
  const definition = useMemo(() => definitionForTab(tab.clave), [tab.clave]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [showPin, setShowPin] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');

  const loadRows = useCallback(async () => {
    if (!definition) { setLoading(false); return; }
    setLoading(true);
    setError('');
    let query = supabase.from(definition.table).select('*').eq('residente_id', residentId);
    if (definition.fixed?.seccion) query = query.eq('seccion', definition.fixed.seccion);
    if (definition.singleton) query = query.limit(1);
    else query = query.order('created_at', { ascending: false });
    const { data, error: queryError } = await query;
    if (queryError) {
      setError('No se pudieron cargar los datos de esta pestaña.');
      setRows([]);
    } else {
      setRows((data ?? []) as Record<string, unknown>[]);
    }
    setLoading(false);
  }, [definition, residentId]);

  useEffect(() => { loadRows(); }, [loadRows]);

  const resetForm = (row?: Record<string, unknown>) => {
    if (!definition) return;
    const next: Record<string, unknown> = {};
    for (const field of definition.fields) next[field.key] = formatInputValue(row?.[field.key], field);
    setForm(next);
    setEditingId(row ? String(row.id) : null);
    setShowForm(true);
    setError('');
  };

  const handleSave = async () => {
    if (!definition || !canEdit) return;
    const missing = definition.fields.find((field) => field.required && !String(form[field.key] ?? '').trim());
    if (missing) { setError(`Completa el campo «${missing.label}».`); return; }
    if (definition.table === 'crm_residencias_observaciones') {
      setShowPin(true);
      setPinError('');
      return;
    }
    setSaving(true);
    setError('');
    const payload: Record<string, unknown> = { residente_id: residentId, ...definition.fixed };
    for (const field of definition.fields) {
      const value = form[field.key];
      if (field.type === 'datetime-local' && value) payload[field.key] = new Date(String(value)).toISOString();
      else if (field.type === 'number') payload[field.key] = value === '' ? null : Number(value);
      else payload[field.key] = value === '' ? null : value;
    }
    const result = editingId
      ? await supabase.from(definition.table).update(payload).eq('id', editingId)
      : await supabase.from(definition.table).insert(payload);
    if (result.error) setError('No se pudo guardar la información. Revisa tus permisos e inténtalo de nuevo.');
    else { setShowForm(false); await loadRows(); }
    setSaving(false);
  };

  const handleConfirmObservationPin = async (pin: string) => {
    if (!definition) return;
    const texto = String(form.texto ?? '').trim();
    if (!texto) { setPinError('Escribe la anotación antes de guardar.'); return; }
    setPinLoading(true);
    setPinError('');
    const { data, error } = await supabase.rpc('crm_residencias_guardar_observacion', {
      p_residente_id: residentId,
      p_seccion: definition.fixed?.seccion ?? 'general',
      p_texto: texto,
      p_pin: pin,
      p_observacion_id: editingId,
    });
    const result = (data as { success: boolean; error_code: string }[] | null)?.[0];
    if (error || !result?.success) {
      const serverMessage = error?.message ?? result?.error_code ?? '';
      const message = serverMessage.includes('PIN_INCORRECTO') ? 'El PIN no es válido o no está activo en la intranet.' : serverMessage.includes('NOT_AUTHORIZED') || serverMessage.includes('AUTH_REQUIRED') ? 'No tienes permiso para guardar anotaciones en esta pestaña.' : 'No se pudo guardar la anotación. Inténtalo de nuevo.';
      console.error('CRM-Residencias observation save failed', serverMessage);
      setPinError(message);
      setPinLoading(false);
      return;
    }
    setPinLoading(false);
    setShowPin(false);
    setShowForm(false);
    setEditingId(null);
    await loadRows();
  };

  const handleDelete = async (id: string) => {
    if (!definition || !canEdit || !window.confirm('¿Quieres eliminar este registro?')) return;
    const { error: deleteError } = await supabase.from(definition.table).delete().eq('id', id);
    if (deleteError) setError('No se pudo eliminar el registro.');
    else await loadRows();
  };

  if (!definition) {
    return <EmptyModule tab={tab} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold" style={{ color: '#0F172A' }}>{tab.nombre}</h2>
          <p className="text-sm" style={{ color: '#64748B' }}>Registra y consulta toda la información de esta sección del expediente.</p>
        </div>
        {canEdit && <button onClick={() => resetForm()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo registro</button>}
      </div>
      {error && <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}><AlertCircle size={15} /><span className="text-xs">{error}</span></div>}
      {loading ? <LoadingState /> : rows.length === 0 ? (
        <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
          <FileText size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} />
          <p className="text-sm font-medium" style={{ color: '#475569' }}>Todavía no hay datos en esta pestaña.</p>
          {canEdit && <p className="text-xs mt-1" style={{ color: '#94A3B8' }}>Pulsa «Nuevo registro» para comenzar.</p>}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {rows.map((row) => (
            <div key={String(row.id)} className="rounded-xl p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#047857' }}>{tab.nombre}</p>
                {canEdit && <div className="flex items-center gap-1"><button onClick={() => resetForm(row)} className="p-1.5 rounded-lg cursor-pointer hover:bg-slate-100" title="Editar"><Pencil size={14} style={{ color: '#0369A1' }} /></button><button onClick={() => handleDelete(String(row.id))} className="p-1.5 rounded-lg cursor-pointer hover:bg-red-50" title="Eliminar"><Trash2 size={14} style={{ color: '#DC2626' }} /></button></div>}
              </div>
              <div className="space-y-2">
                {definition.fields.map((field) => {
                  const value = row[field.key];
                  if (value === null || value === undefined || value === '' || value === false) return null;
                  return <div key={field.key}><p className="text-[11px] font-medium" style={{ color: '#94A3B8' }}>{field.label}</p><p className="text-sm whitespace-pre-wrap" style={{ color: '#334155' }}>{field.type === 'checkbox' ? 'Sí' : String(value)}</p></div>;
                })}
              </div>
              {definition.table === 'crm_residencias_observaciones' && (row.autor_area || row.fecha) && (
                <div className="mt-3 pt-3 flex items-center justify-between gap-2" style={{ borderTop: '1px solid #E2E8F0' }}>
                  <span className="text-xs font-medium truncate" style={{ color: '#475569' }}>{row.autor_area ? String(row.autor_area) : 'Sin autor registrado'}</span>
                  {row.fecha && <span className="text-xs whitespace-nowrap" style={{ color: '#64748B' }}>{new Date(String(row.fecha)).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {showForm && <RecordForm definition={definition} tabName={tab.nombre} form={form} setForm={setForm} onClose={() => setShowForm(false)} onSave={handleSave} saving={saving} error={error} editing={Boolean(editingId)} />}
      {showPin && <ObservationPinModal editing={Boolean(editingId)} loading={pinLoading} error={pinError} onClose={() => { if (!pinLoading) setShowPin(false); }} onConfirm={handleConfirmObservationPin} />}
    </div>
  );
}

function ObservationPinModal({ editing, loading, error, onClose, onConfirm }: { editing: boolean; loading: boolean; error: string; onClose: () => void; onConfirm: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  return <div className="fixed inset-0 z-[125] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)' }}>
    <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ backgroundColor: '#047857' }}><div className="flex items-center gap-3"><Save size={20} className="text-white" /><div><h3 className="font-bold text-white">Confirmar con PIN</h3><p className="text-xs" style={{ color: '#D1FAE5' }}>{editing ? 'Se actualizará la anotación' : 'Se registrará la anotación'}</p></div></div><button onClick={onClose} className="p-1.5 rounded-lg cursor-pointer" style={{ color: '#FFFFFF' }}><X size={17} /></button></div>
      <div className="p-5 space-y-4">
        <p className="text-sm leading-relaxed" style={{ color: '#334155' }}>Al confirmar, la anotación se guardará con el <strong>nombre del titular del PIN</strong>, la fecha y la hora actuales.</p>
        <div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de fichaje</label><input autoFocus type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Introduce un PIN de la intranet" className="w-full rounded-lg px-3 py-2.5 text-center text-lg tracking-[0.35em] outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /><p className="text-xs mt-1.5" style={{ color: '#64748B' }}>Puede ser el PIN de cualquier persona activa de la intranet.</p></div>
        {error && <div className="rounded-lg px-3 py-2 text-xs" style={{ color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>{error}</div>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => onConfirm(pin)} disabled={loading || pin.length < 4} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}>{loading ? <Clock size={14} className="animate-spin" /> : <Save size={14} />}{loading ? 'Guardando...' : 'Guardar anotación'}</button></div>
      </div>
    </div>
  </div>;
}

function RecordForm({ definition, tabName, form, setForm, onClose, onSave, saving, error, editing }: { definition: RecordDefinition; tabName: string; form: Record<string, unknown>; setForm: (next: Record<string, unknown>) => void; onClose: () => void; onSave: () => void; saving: boolean; error: string; editing: boolean }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }}>
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
        <div className="flex items-center justify-between mb-5"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editing ? 'Editar registro' : 'Nuevo registro'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>{tabName}</p></div><button onClick={onClose} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {definition.fields.map((field) => {
            const value = form[field.key] ?? emptyValue(field);
            if (field.type === 'checkbox') return <label key={field.key} className="flex items-center gap-2 rounded-lg px-3 py-3 cursor-pointer" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}><input type="checkbox" checked={Boolean(value)} onChange={(event) => setForm({ ...form, [field.key]: event.target.checked })} /><span className="text-sm" style={{ color: '#334155' }}>{field.label}</span></label>;
            return <label key={field.key} className={field.type === 'textarea' ? 'md:col-span-2' : ''}><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>{field.label}{field.required ? ' *' : ''}</span>{field.type === 'textarea' ? <textarea rows={4} value={String(value)} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} placeholder={field.placeholder} className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /> : <input type={field.type ?? 'text'} value={String(value)} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} placeholder={field.placeholder} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} />}</label>;
          })}
        </div>
        {error && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{error}</p>}
        <div className="flex justify-end gap-2 mt-6"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={onSave} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Save size={14} />{saving ? 'Guardando...' : 'Guardar'}</button></div>
      </div>
    </div>
  );
}

function EmptyModule({ tab }: { tab: CrmResidenciasPestana }) {
  return <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><AlertCircle size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><h2 className="font-bold text-base" style={{ color: '#0F172A' }}>{tab.nombre}</h2><p className="text-sm mt-1" style={{ color: '#64748B' }}>Esta pestaña está preparada para ampliarse con su formulario específico.</p></div>;
}

function LoadingState() {
  return <div className="text-center py-12"><Clock size={24} className="mx-auto mb-2 animate-spin" style={{ color: '#047857' }} /><p className="text-sm" style={{ color: '#64748B' }}>Cargando información...</p></div>;
}

interface DerivacionReportData {
  resident: Residente;
  centerName: string;
  derivacion: { fecha_hora: string; motivo: string; destino: string; medio_transporte: string };
  contacts: Record<string, unknown>[];
  addresses: Record<string, unknown>[];
  extra: Record<string, unknown> | null;
  medicalReports: Record<string, unknown>[];
  treatments: Record<string, unknown>[];
  restraints: Record<string, unknown>[];
  observations: Record<string, unknown>[];
}

function reportValue(row: Record<string, unknown> | null, key: string): string {
  const value = row?.[key];
  if (value === null || value === undefined || value === '') return 'Sin datos';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  return String(value);
}

function buildDerivacionPdf(data: DerivacionReportData): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 16;

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - 14) { doc.addPage(); y = 16; }
  };
  const line = (label: string, value: string) => {
    const lines = doc.splitTextToSize(`${label}: ${value}`, pageWidth - margin * 2);
    ensureSpace(lines.length * 4.5 + 2);
    doc.setFont('helvetica', 'normal');
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 1.5;
  };
  const section = (title: string) => {
    ensureSpace(12);
    y += 3;
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y - 4, pageWidth - margin * 2, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(title, margin + 3, y + 0.5);
    doc.setTextColor(15, 23, 42);
    y += 8;
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('INFORME DE DERIVACIÓN', margin, y);
  y += 7;
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text('CRM-Residencias · Portal de Empleados Resican', margin, y);
  y += 5;
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  section('DATOS DE LA DERIVACIÓN');
  line('Fecha y hora', new Date(data.derivacion.fecha_hora).toLocaleString('es-ES'));
  line('Destino', data.derivacion.destino);
  line('Medio de transporte', data.derivacion.medio_transporte);
  line('Motivo', data.derivacion.motivo);

  section('DATOS PERSONALES');
  line('Nombre', `${data.resident.nombre} ${data.resident.apellidos}`.trim());
  line('Centro', data.centerName);
  line('Código de residente', data.resident.codigo ?? 'Sin datos');
  line('DNI/NIE', data.resident.dni ?? 'Sin datos');
  line('Número de Seguridad Social', data.resident.numero_seguridad_social ?? 'Sin datos');
  line('CIP / tarjeta sanitaria', data.resident.cip_aut ?? 'Sin datos');
  line('Fecha de nacimiento', data.resident.fecha_nacimiento ?? 'Sin datos');
  line('Sexo', data.resident.sexo ?? 'Sin datos');
  line('Habitación y cama', `${data.resident.habitacion ?? 'Sin datos'} / ${data.resident.cama ?? 'Sin datos'}`);
  line('Fecha de ingreso', data.resident.fecha_ingreso ?? 'Sin datos');

  section('CONTACTO FAMILIAR');
  if (!data.contacts.length) line('Contacto', 'Sin datos');
  data.contacts.forEach((contact, index) => {
    line(`Contacto ${index + 1}`, `${reportValue(contact, 'nombre')} · ${reportValue(contact, 'parentesco')}`);
    line('Identificación', reportValue(contact, 'numero_identificacion'));
    line('Teléfono / email', `${reportValue(contact, 'telefono')} / ${reportValue(contact, 'email')}`);
  });
  data.addresses.forEach((address, index) => line(`Dirección ${index + 1}`, `${reportValue(address, 'domicilio')}, ${reportValue(address, 'municipio')} · Teléfono: ${reportValue(address, 'telefono')}`));

  section('DATOS ADICIONALES');
  const extraFields: [string, string][] = [
    ['Tipo de estancia', 'tipo_estancia'], ['Pagador', 'pagador'], ['Avalista', 'avalista'],
    ['Representante legal', 'representante_legal'], ['Grupo', 'grupo'], ['Seguro privado', 'seguro_privado'],
    ['Seguro de accidentes', 'seguro_accidentes'], ['Voluntades escritas', 'voluntades_escritas'],
    ['Observaciones', 'observaciones'],
  ];
  extraFields.forEach(([label, key]) => line(label, reportValue(data.extra, key)));

  section('INFORMACIÓN MÉDICA');
  if (!data.medicalReports.length) line('Informes médicos', 'Sin datos');
  data.medicalReports.forEach((report, index) => {
    line(`Informe ${index + 1} · Fecha`, reportValue(report, 'fecha'));
    line('Alergias', reportValue(report, 'alergias'));
    line('Patologías', reportValue(report, 'patologias'));
    line('Antecedentes', reportValue(report, 'antecedentes'));
    line('Medicación actual', reportValue(report, 'medicacion_actual'));
    line('Dieta', reportValue(report, 'dieta'));
    line('Estado actual', reportValue(report, 'estado_actual'));
    line('Pruebas diagnósticas', reportValue(report, 'pruebas_diagnosticas'));
  });

  section('TRATAMIENTOS');
  if (!data.treatments.length) line('Tratamientos', 'Sin datos');
  data.treatments.forEach((treatment, index) => {
    line(`Tratamiento ${index + 1}`, reportValue(treatment, 'descripcion'));
    line('Principio activo y vía', `${reportValue(treatment, 'principio_activo')} · ${reportValue(treatment, 'via_administracion')}`);
    line('Pauta', reportValue(treatment, 'pauta_especial'));
    line('Indicación', reportValue(treatment, 'indicacion'));
    line('Estado', reportValue(treatment, 'activo'));
  });

  section('SUJECIONES Y OBSERVACIONES');
  if (!data.restraints.length) line('Sujeciones', 'Sin datos');
  data.restraints.forEach((restraint, index) => line(`Sujeción ${index + 1}`, `${reportValue(restraint, 'tipo_sujecion')} · Motivo: ${reportValue(restraint, 'motivo')}`));
  if (!data.observations.length) line('Observaciones', 'Sin datos');
  data.observations.forEach((observation) => line(new Date(reportValue(observation, 'fecha')).toLocaleDateString('es-ES'), reportValue(observation, 'texto')));

  ensureSpace(18);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Documento generado el ${new Date().toLocaleString('es-ES')} · Uso sanitario y asistencial`, margin, pageHeight - 9);
  return doc;
}

function DerivacionModal({ onClose, onConfirm, loading, error }: { onClose: () => void; onConfirm: (pin: string, motivo: string) => void; loading: boolean; error: string }) {
  const [pin, setPin] = useState('');
  const [motivo, setMotivo] = useState('Derivación a urgencias');
  const [pinSolicitado, setPinSolicitado] = useState(false);

  const confirmar = () => {
    if (!pinSolicitado) {
      setPinSolicitado(true);
      return;
    }
    onConfirm(pin, motivo);
  };

  return <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)' }}>
    <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ backgroundColor: '#991B1B' }}><div className="flex items-center gap-3"><Ambulance size={20} className="text-white" /><div><h3 className="font-bold text-white">Derivación sanitaria</h3><p className="text-xs" style={{ color: '#FECACA' }}>Se generará el informe para urgencias</p></div></div><button onClick={onClose} className="p-1.5 rounded-lg cursor-pointer" style={{ color: '#FFFFFF' }}><X size={17} /></button></div>
      <div className="p-5 space-y-4">
        <div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Motivo de la derivación</label><textarea value={motivo} onChange={(event) => setMotivo(event.target.value)} rows={3} className="w-full rounded-lg px-3 py-2 text-sm outline-none resize-y" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /></div>
        {pinSolicitado && <div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de fichaje</label><input autoFocus type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Introduce un PIN de la intranet" className="w-full rounded-lg px-3 py-2.5 text-center text-lg tracking-[0.35em] outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /><p className="text-xs mt-1.5" style={{ color: '#64748B' }}>Puede ser el PIN de cualquier persona activa de la intranet.</p></div>}
        {error && <div className="rounded-lg px-3 py-2 text-xs" style={{ color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>{error}</div>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={confirmar} disabled={loading || !motivo.trim() || (pinSolicitado && pin.length < 4)} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>{loading ? <Clock size={14} className="animate-spin" /> : <Ambulance size={14} />}{loading ? 'Generando informe...' : pinSolicitado ? 'Confirmar y generar' : 'Confirmar'}</button></div>
      </div>
    </div>
  </div>;
}

export default function CrmResidenciasPanel({ email, onLogout, onNavigateEmployee, availableProfiles, onNavigateProfile }: CrmResidenciasPanelProps) {
  const [pestanas, setPestanas] = useState<CrmResidenciasPestana[]>([]);
  const [residentes, setResidentes] = useState<Residente[]>([]);
  const [centros, setCentros] = useState<Centro[]>([]);
  const [activeTab, setActiveTab] = useState('residentes');
  const [activeSection, setActiveSection] = useState<CrmSection>('general');
  const [selectedResident, setSelectedResident] = useState<Residente | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showResidentForm, setShowResidentForm] = useState(false);
  const [editingResident, setEditingResident] = useState<Residente | null>(null);
  const [residentSaving, setResidentSaving] = useState(false);
  const [residentError, setResidentError] = useState('');
  const [moduleCanEdit, setModuleCanEdit] = useState(false);
  const [residentForm, setResidentForm] = useState<Record<string, unknown>>({});
  const [showDerivacion, setShowDerivacion] = useState(false);
  const [derivacionLoading, setDerivacionLoading] = useState(false);
  const [derivacionError, setDerivacionError] = useState('');
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [panelTab, setPanelTab] = useState<ResidenciasPanelTab>('residentes');
  const [panelPermisos, setPanelPermisos] = useState<Record<string, ResidenciasPermission>>({});
  const [showNotaPicker, setShowNotaPicker] = useState(false);
  const [showNotaModal, setShowNotaModal] = useState(false);
  const [notaResident, setNotaResident] = useState<Residente | null>(null);
  const [notaSearch, setNotaSearch] = useState('');
  const [notaTexto, setNotaTexto] = useState('');
  const [notaSaving, setNotaSaving] = useState(false);
  const [notaError, setNotaError] = useState('');
  const [residentPage, setResidentPage] = useState(1);
  const [deleteResidentTarget, setDeleteResidentTarget] = useState<Residente | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [residentStatus, setResidentStatus] = useState<ResidentStatus>('activos');
  const [residentActionId, setResidentActionId] = useState<string | null>(null);
  const [residentActionError, setResidentActionError] = useState('');
  const [restoreResidentTarget, setRestoreResidentTarget] = useState<Residente | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreError, setRestoreError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    const [{ data: tabData, error: tabError }, { data: residentData, error: residentErrorData }, { data: centerData }] = await Promise.all([
      supabase.from('crm_residencias_pestanas').select('id, clave, nombre, seccion, orden').eq('activo', true).order('orden'),
      supabase.from('crm_residencias_residentes').select('id, centro_id, nombre, apellidos, codigo, dni, numero_seguridad_social, cip_aut, tipologia, estado_civil, lugar_nacimiento, sexo, fecha_nacimiento, habitacion, cama, fecha_ingreso, activo, borrado_at').order('apellidos').order('nombre'),
      supabase.from('centros').select('id, nombre').order('nombre'),
    ]);
    if (tabError || residentErrorData) setLoadError('No se pudieron cargar los datos de CRM-Residencias.');
    setPestanas((tabData ?? []) as CrmResidenciasPestana[]);
    setResidentes((residentData ?? []) as Residente[]);
    setCentros((centerData ?? []) as Centro[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.user?.id) return;
      supabase.from('user_profiles').select('role, roles').eq('id', session.user.id).maybeSingle().then(({ data }) => {
        const profile = data as { role?: string; roles?: string[] } | null;
        const roles = [profile?.role, ...(profile?.roles ?? [])].filter((role): role is string => Boolean(role));
        setUserRoles(roles);
        setModuleCanEdit(roles.some((role) => role === 'crm_residencias' || role === 'admin' || role === 'rrhh'));
      });
    });
  }, [loadData]);

  const groupedTabs = useMemo(() => {
    const map = new Map<string, CrmResidenciasPestana[]>();
    for (const tab of pestanas) map.set(tab.seccion, [...(map.get(tab.seccion) ?? []), tab]);
    return Array.from(map.entries());
  }, [pestanas]);

  const activeSectionTabs = useMemo(
    () => groupedTabs.find(([section]) => section === activeSection)?.[1] ?? [],
    [activeSection, groupedTabs],
  );

  const selectSection = (section: CrmSection) => {
    const tabs = groupedTabs.find(([sectionKey]) => sectionKey === section)?.[1] ?? [];
    const firstTab = section === 'general'
      ? tabs.find((tab) => tab.clave === 'residentes') ?? tabs[0]
      : tabs[0];
    setActiveSection(section);
    if (!firstTab) return;
    setActiveTab(firstTab.clave);
    if (firstTab.clave === 'residentes') setSelectedResident(null);
  };

  const filteredResidents = useMemo(() => {
    const value = search.trim().toLowerCase();
    return residentes.filter((resident) => {
      if (residentStatus === 'borrados' ? !resident.borrado_at : resident.borrado_at || (residentStatus === 'activos' ? !resident.activo : resident.activo)) return false;
      return !value || `${resident.nombre} ${resident.apellidos} ${resident.dni ?? ''} ${resident.codigo ?? ''}`.toLowerCase().includes(value);
    });
  }, [residentes, search, residentStatus]);

  const totalResidentPages = Math.max(1, Math.ceil(filteredResidents.length / RESIDENTS_PER_PAGE));
  const currentPage = Math.min(residentPage, totalResidentPages);
  const pageResidents = useMemo(
    () => filteredResidents.slice((currentPage - 1) * RESIDENTS_PER_PAGE, currentPage * RESIDENTS_PER_PAGE),
    [filteredResidents, currentPage],
  );
  useEffect(() => { setResidentPage(1); }, [search, residentStatus]);

  const activePestana = pestanas.find((tab) => tab.clave === activeTab) ?? null;
  const centerName = (id: string | null) => centros.find((center) => center.id === id)?.nombre ?? 'Sin centro';

  const canManagePermisos = userRoles.some((role) => PERMISOS_MANAGER_ROLES.includes(role));
  const canViewLogs = userRoles.some((role) => role === 'admin' || role === 'rrhh');
  const panelPermisosLoaded = useRef(false);
  useEffect(() => {
    if (!canManagePermisos || panelPermisosLoaded.current) return;
    panelPermisosLoaded.current = true;
    const claves = PANEL_TAB_PERMISSION_CLAVES;
    Promise.all(claves.map(async (pestana) => ({
      clave: pestana,
      permisos: await Promise.all((['view', 'create', 'edit', 'delete'] as ResidenciasAction[]).map(async (action) => ({
        action,
        allowed: await supabase.rpc('crm_residencias_tiene_permiso', { p_pestana: pestana, p_accion: PERMISSION_ACTIONS[action] }).then(({ data }) => Boolean(data)),
      }))),
    }))).then((results) => {
      setPanelPermisos(results.reduce<Record<string, ResidenciasPermission>>((accumulator, { clave, permisos }) => {
        accumulator[clave] = permisos.reduce<ResidenciasPermission>((accumulatorActions, { action, allowed }) => ({ ...accumulatorActions, [action]: allowed }), { ...EMPTY_PANEL_PERMISSION });
        return accumulator;
      }, {}));
    }).catch((cause) => console.error('CRM-Residencias panel permissions load failed', cause));
  }, [canManagePermisos]);

  const panelPermission = (clave: string): ResidenciasPermission => {
    if (canManagePermisos || moduleCanEdit) return { view: true, create: true, edit: true, delete: true };
    return panelPermisos[clave] ?? EMPTY_PANEL_PERMISSION;
  };

  const residenteOptions: SeguimientoResidenteOption[] = useMemo(
    () => residentes.filter((resident) => resident.activo && !resident.borrado_at).map(({ id, nombre, apellidos, codigo }) => ({ id, nombre, apellidos, codigo })),
    [residentes],
  );

  const openNotaForResident = (resident: Residente) => {
    setNotaResident(resident);
    setNotaTexto('');
    setNotaError('');
    setShowNotaPicker(false);
    setShowNotaModal(true);
  };

  const saveNota = async () => {
    if (!notaResident || !notaTexto.trim()) { setNotaError('Escribe el contenido de la nota.'); return; }
    setNotaSaving(true);
    setNotaError('');
    const { error: notaErrorData } = await supabase.from('crm_residencias_observaciones').insert({
      residente_id: notaResident.id,
      seccion: 'general',
      fecha: new Date().toISOString(),
      texto: notaTexto.trim(),
      autor_area: email,
    });
    if (notaErrorData) {
      console.error('CRM-Residencias nota save failed', notaErrorData);
      setNotaError('No se pudo guardar la nota. Revisa tus permisos e inténtalo de nuevo.');
    } else {
      setShowNotaModal(false);
    }
    setNotaSaving(false);
  };

  const residentFields: FieldDef[] = [
    text('nombre', 'Nombre', true),
    text('apellidos', 'Apellidos'),
    text('codigo', 'Código de residente'),
    text('dni', 'DNI/NIE'),
    text('numero_seguridad_social', 'Número de Seguridad Social'),
    text('cip_aut', 'CIP / tarjeta sanitaria'),
    text('tipologia', 'Tipología'),
    select('estado_civil', 'Estado civil', [
      { value: 'soltero', label: 'Soltero/a' },
      { value: 'casado', label: 'Casado/a' },
      { value: 'viudo', label: 'Viudo/a' },
      { value: 'divorciado', label: 'Divorciado/a' },
      { value: 'separado', label: 'Separado/a' },
      { value: 'pareja_de_hecho', label: 'Pareja de hecho' },
      { value: 'sin_asignar', label: 'Sin asignar' },
    ]),
    text('lugar_nacimiento', 'Lugar de nacimiento'),
    select('sexo', 'Sexo', [
      { value: 'hombre', label: 'Hombre' },
      { value: 'mujer', label: 'Mujer' },
      { value: 'sin_asignar', label: 'Sin asignar' },
    ]),
    date('fecha_nacimiento', 'Fecha de nacimiento'),
    text('habitacion', 'Habitación'),
    text('cama', 'Cama'),
    date('fecha_ingreso', 'Fecha de ingreso'),
  ];

  const openResidentForm = (resident?: Residente) => {
    const next: Record<string, unknown> = {};
    for (const field of residentFields) next[field.key] = resident?.[field.key as keyof Residente] ?? '';
    next.centro_id = resident?.centro_id ?? centros[0]?.id ?? '';
    setResidentForm(next);
    setEditingResident(resident ?? null);
    setResidentError('');
    setShowResidentForm(true);
  };

  const saveResident = async () => {
    if (!String(residentForm.nombre ?? '').trim()) { setResidentError('El nombre es obligatorio.'); return; }
    setResidentSaving(true);
    setResidentError('');
    const payload = { ...residentForm, nombre: String(residentForm.nombre).trim(), apellidos: String(residentForm.apellidos ?? '').trim() };
    const result = editingResident
      ? await supabase.from('crm_residencias_residentes').update(payload).eq('id', editingResident.id)
      : await supabase.from('crm_residencias_residentes').insert(payload);
    if (result.error) setResidentError('No se pudo guardar el residente. Revisa los datos e inténtalo de nuevo.');
    else { setShowResidentForm(false); await loadData(); }
    setResidentSaving(false);
  };

  const deleteResident = (resident: Residente) => {
    if (!moduleCanEdit || resident.borrado_at || residentActionId) return;
    setDeleteError('');
    setDeleteResidentTarget(resident);
  };

  const requestRestoreResident = (resident: Residente) => {
    if (!moduleCanEdit || !resident.borrado_at || residentActionId) return;
    setRestoreResidentTarget(resident);
    setRestoreError('');
  };

  const handleToggleResidentActivo = async (resident: Residente) => {
    if (!moduleCanEdit || resident.borrado_at || residentActionId) return;
    setResidentActionId(resident.id);
    setResidentActionError('');
    const { data, error } = await supabase.rpc('crm_residencias_toggle_residente_activo', {
      p_residente_id: resident.id,
      p_activo: !resident.activo,
    });
    const result = (data as { success: boolean; error_code: string }[] | null)?.[0];
    if (error || !result?.success) {
      console.error('CRM-Residencias resident status change failed', error?.message ?? result?.error_code);
      setResidentActionError('No se pudo cambiar el estado del expediente. Inténtalo de nuevo.');
    } else {
      await loadData();
    }
    setResidentActionId(null);
  };

  const handleConfirmRestoreResident = async (pin: string) => {
    if (!restoreResidentTarget) return;
    if (!pin.trim()) { setRestoreError('Introduce un PIN para continuar.'); return; }
    setRestoreLoading(true);
    setRestoreError('');
    const { data, error } = await supabase.rpc('crm_residencias_restaurar_residente', {
      p_residente_id: restoreResidentTarget.id,
      p_pin: pin,
    });
    const result = (data as { success: boolean; error_code: string }[] | null)?.[0];
    if (error || !result?.success) {
      const serverMessage = error?.message ?? result?.error_code ?? '';
      const message = serverMessage.includes('PIN_INCORRECTO') ? 'El PIN no es válido o no está activo en la intranet.' : serverMessage.includes('NOT_AUTHORIZED') || serverMessage.includes('AUTH_REQUIRED') ? 'No tienes permiso para restaurar expedientes.' : serverMessage.includes('RESIDENT_NOT_FOUND') ? 'El expediente ya no existe.' : serverMessage.includes('RESIDENT_NOT_DELETED') ? 'Este expediente ya no está en la papelera.' : 'No se pudo restaurar el expediente. Inténtalo de nuevo.';
      console.error('CRM-Residencias resident restore failed', serverMessage);
      setRestoreError(message);
      setRestoreLoading(false);
      return;
    }
    setRestoreResidentTarget(null);
    setRestoreLoading(false);
    setSelectedResident(null);
    await loadData();
  };

  const handleConfirmDeleteResident = async (pin: string) => {
    if (!deleteResidentTarget) return;
    setDeleteLoading(true);
    setDeleteError('');
    const { data, error } = await supabase.rpc('crm_residencias_borrar_residente', {
      p_residente_id: deleteResidentTarget.id,
      p_pin: pin,
    });
    const result = (data as { success: boolean; error_code: string }[] | null)?.[0];
    if (error || !result?.success) {
      const serverMessage = error?.message ?? result?.error_code ?? '';
      const message = serverMessage.includes('PIN_INCORRECTO') ? 'El PIN no es válido o no está activo en la intranet.' : serverMessage.includes('NOT_AUTHORIZED') || serverMessage.includes('AUTH_REQUIRED') ? 'No tienes permiso para eliminar expedientes.' : serverMessage.includes('RESIDENT_NOT_FOUND') ? 'El expediente ya no existe.' : serverMessage.includes('RESIDENT_ALREADY_DELETED') ? 'Este expediente ya está en la papelera.' : 'No se pudo eliminar el expediente. Inténtalo de nuevo.';
      console.error('CRM-Residencias resident delete failed', serverMessage);
      setDeleteError(message);
      setDeleteLoading(false);
      return;
    }
    setDeleteResidentTarget(null);
    setDeleteLoading(false);
    setSelectedResident(null);
    await loadData();
  };

  const handleCreateDerivacion = async (pin: string, motivo: string) => {
    if (!selectedResident) return;
    setDerivacionLoading(true);
    setDerivacionError('');
    const { data: derivacionData, error: derivacionRpcError } = await supabase.rpc('crm_residencias_crear_derivacion', {
      p_residente_id: selectedResident.id,
      p_pin: pin,
      p_motivo: motivo,
      p_destino: 'Urgencias',
      p_medio_transporte: 'Ambulancia',
    });
    if (derivacionRpcError || !derivacionData || derivacionData.length === 0) {
      const serverMessage = derivacionRpcError?.message ?? '';
      const message = serverMessage.includes('PIN_INCORRECTO') ? 'El PIN no es válido o no está activo en la intranet.' : serverMessage.includes('MOTIVO_REQUIRED') ? 'Escribe el motivo de la derivación.' : serverMessage.includes('NOT_AUTHORIZED') ? 'No tienes permiso para generar derivaciones.' : 'No se pudo validar la derivación. Inténtalo de nuevo.';
      setDerivacionError(message);
      setDerivacionLoading(false);
      return;
    }

    const [contactsResult, addressesResult, extraResult, medicalResult, treatmentsResult, restraintsResult, observationsResult] = await Promise.all([
      supabase.from('crm_residencias_contactos').select('*').eq('residente_id', selectedResident.id).order('es_principal', { ascending: false }),
      supabase.from('crm_residencias_direcciones').select('*').eq('residente_id', selectedResident.id),
      supabase.from('crm_residencias_datos_adicionales').select('*').eq('residente_id', selectedResident.id).maybeSingle(),
      supabase.from('crm_residencias_informes_medicos').select('*').eq('residente_id', selectedResident.id).order('fecha', { ascending: false }),
      supabase.from('crm_residencias_tratamientos').select('*').eq('residente_id', selectedResident.id).order('activo', { ascending: false }).order('fecha_inicio', { ascending: false }),
      supabase.from('crm_residencias_sujeciones').select('*').eq('residente_id', selectedResident.id).order('desde_fecha', { ascending: false }),
      supabase.from('crm_residencias_observaciones').select('*').eq('residente_id', selectedResident.id).order('fecha', { ascending: false }),
    ]);
    const queryResults = [contactsResult, addressesResult, extraResult, medicalResult, treatmentsResult, restraintsResult, observationsResult];
    if (queryResults.some((result) => result.error)) {
      setDerivacionError('La derivación se ha registrado, pero no se pudo reunir toda la información del informe.');
      setDerivacionLoading(false);
      return;
    }

    const derivacion = (derivacionData as { derivacion_id: string; fecha_hora: string }[])[0];
    const reportData: DerivacionReportData = {
      resident: selectedResident,
      centerName: centerName(selectedResident.centro_id),
      derivacion: { fecha_hora: derivacion.fecha_hora, motivo, destino: 'Urgencias', medio_transporte: 'Ambulancia' },
      contacts: (contactsResult.data ?? []) as Record<string, unknown>[],
      addresses: (addressesResult.data ?? []) as Record<string, unknown>[],
      extra: (extraResult.data ?? null) as Record<string, unknown> | null,
      medicalReports: (medicalResult.data ?? []) as Record<string, unknown>[],
      treatments: (treatmentsResult.data ?? []) as Record<string, unknown>[],
      restraints: (restraintsResult.data ?? []) as Record<string, unknown>[],
      observations: (observationsResult.data ?? []) as Record<string, unknown>[],
    };
    const pdf = buildDerivacionPdf(reportData);
    const safeName = `${selectedResident.nombre}_${selectedResident.apellidos}`.trim().replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ -]/g, '').replace(/\s+/g, '_');
    pdf.save(`Derivacion_${safeName}.pdf`);
    setShowDerivacion(false);
    setDerivacionLoading(false);
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F8FAFC' }}>
      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}
      <header className="sticky top-0 z-50" style={{ background: 'linear-gradient(135deg, #064E3B, #047857)', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
        <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {availableProfiles && onNavigateProfile ? <ProfileSwitcher currentLabel="CRM-Residencias" options={availableProfiles} onNavigate={onNavigateProfile} headerText="#D1FAE5" /> : onNavigateEmployee && <button onClick={onNavigateEmployee} className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#D1FAE5' }}><ChevronLeft size={16} /></button>}
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}><Building2 size={18} className="text-white" /></div>
            <div><h1 className="text-white font-bold text-sm sm:text-lg">CRM-Residencias</h1><p className="text-white/60 text-xs hidden sm:block">Expediente residencial completo</p></div>
          </div>
          <div className="flex items-center gap-2">{panelTab === 'residentes' && !selectedResident && <button onClick={() => { setNotaSearch(''); setNotaError(''); setShowNotaPicker(true); }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }}><StickyNote size={13} /><span className="hidden sm:inline">Añadir nota</span></button>}<SocietySwitcher textColor="#D1FAE5" bgColor="rgba(255,255,255,0.08)" borderColor="rgba(255,255,255,0.12)" /><div className="hidden lg:block text-right"><p className="text-white text-xs">{email}</p><p className="text-white/60 text-xs">CRM-Residencias</p></div><button onClick={onLogout} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }}><LogOut size={13} /><span className="hidden sm:inline">Cerrar sesión</span></button><button onClick={() => setShowChangePassword(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#D1FAE5' }}><KeyRound size={13} /><span className="hidden lg:inline">Cambiar contraseña</span></button></div>
        </div>
      </header>

      <main className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="space-y-3 mb-6">
          <nav className="flex gap-1 overflow-x-auto rounded-xl p-1" aria-label="Secciones de CRM-Residencias" style={{ backgroundColor: '#FFFFFF', border: '1px solid #D1FAE5' }}>
            {([
              ['residentes', 'Residentes'],
              ['incidencias', 'Incidencias'],
              ['actividades', 'Actividades'],
              ['actas', 'Actas'],
              ['tratamientos', 'Tratamientos'],
              ['estadisticas', 'Estadísticas'],
              ['calendario', 'Calendario y notas'],
              ['ayuda', 'Ayuda'],
              ...(canManagePermisos ? [['permisos', 'Permisos'] as const] : []),
              ...(canViewLogs ? [['logs', 'Logs'] as const] : []),
            ] as [ResidenciasPanelTab, string][]).map(([clave, label]) => (
              <button
                key={clave}
                type="button"
                onClick={() => { setPanelTab(clave); if (clave !== 'residentes') return; setSelectedResident(null); const firstTab = groupedTabs.find(([section]) => section === 'general')?.[1].find((tab) => tab.clave === 'residentes'); if (firstTab) setActiveTab(firstTab.clave); setActiveSection('general'); }}
                className="flex-shrink-0 rounded-lg px-4 py-2.5 text-xs font-semibold transition-all"
                style={{ backgroundColor: panelTab === clave ? '#047857' : 'transparent', color: panelTab === clave ? '#FFFFFF' : '#475569', cursor: 'pointer' }}
              >
                {label}
              </button>
            ))}
          </nav>
          {panelTab === 'residentes' && <nav className="flex gap-1 overflow-x-auto rounded-xl p-1" aria-label="Áreas del expediente" style={{ backgroundColor: '#FFFFFF', border: '1px solid #D1FAE5' }}>
            {SECTION_ORDER.map((section) => {
              const hasTabs = groupedTabs.some(([sectionKey]) => sectionKey === section);
              const isActive = activeSection === section;
              return (
                <button
                  key={section}
                  type="button"
                  disabled={!hasTabs}
                  onClick={() => selectSection(section)}
                  className="flex-shrink-0 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all"
                  style={{
                    backgroundColor: isActive ? '#047857' : 'transparent',
                    color: isActive ? '#FFFFFF' : hasTabs ? '#475569' : '#CBD5E1',
                    cursor: hasTabs ? 'pointer' : 'not-allowed',
                  }}
                >
                  {SECTION_LABELS[section]}
                </button>
              );
            })}
          </nav>}
          {panelTab === 'residentes' && <div className="flex flex-wrap gap-1 rounded-xl p-1.5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
            {activeSectionTabs.map((tab) => (
              <button
                key={tab.clave}
                type="button"
                onClick={() => { setActiveTab(tab.clave); if (tab.clave === 'residentes') setSelectedResident(null); }}
                className="rounded-lg px-3 py-2 text-xs font-medium transition-all"
                style={{ backgroundColor: activeTab === tab.clave ? '#D1FAE5' : 'transparent', color: activeTab === tab.clave ? '#065F46' : '#64748B', cursor: 'pointer' }}
              >
                {tab.nombre}
              </button>
            ))}
          </div>}
        </div>

        {loading ? <LoadingState /> : loadError ? <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}><p className="text-sm" style={{ color: '#B91C1C' }}>{loadError}</p></div> : panelTab === 'logs' && canViewLogs ? (
          <CrmResidenciasLogsModule />
        ) : panelTab === 'permisos' ? (
          <CrmResidenciasPermisosModule />
        ) : panelTab === 'incidencias' ? (
          <CrmResidenciasPanelModule mode="incidencias" residentes={residenteOptions} canCreate={panelPermission('incidencias').create} canEdit={panelPermission('incidencias').edit} canDelete={panelPermission('incidencias').delete} />
        ) : panelTab === 'actividades' ? (
          <CrmResidenciasPanelModule mode="actividades" residentes={residenteOptions} canCreate={panelPermission('actividades').create} canEdit={panelPermission('actividades').edit} canDelete={panelPermission('actividades').delete} />
        ) : panelTab === 'actas' ? (
          <CrmResidenciasActasModule canCreate={panelPermission('actas').create} canEdit={panelPermission('actas').edit} canDelete={panelPermission('actas').delete} />
        ) : panelTab === 'tratamientos' ? (
          <CrmResidenciasTratamientosModule residentes={residenteOptions} canCreate={panelPermission('tratamientos').create} canEdit={panelPermission('tratamientos').edit} />
        ) : panelTab === 'estadisticas' ? (
          <CrmResidenciasEstadisticasModule residentes={residenteOptions} />
        ) : panelTab === 'calendario' ? (
          <CrmResidenciasCalendarioModule residentes={residenteOptions} canEdit={moduleCanEdit} />
        ) : panelTab === 'ayuda' ? (
          <HelpPanel currentProfileName="CRM-Residencias" accentColor="#047857" />
        ) : !selectedResident && activeTab === 'seguimiento_diario' ? (
          <CrmResidenciasSeguimientoModule residentes={residentes} canEdit={moduleCanEdit} />
        ) : !selectedResident ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>{activeTab === 'residentes' ? 'Residentes' : activePestana?.nombre}</h2><p className="text-sm" style={{ color: '#64748B' }}>{activeTab === 'residentes' ? 'Selecciona un residente para abrir su expediente completo.' : 'Selecciona un residente para introducir información en esta pestaña.'}</p></div>{moduleCanEdit && <button onClick={() => openResidentForm()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo residente</button>}</div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, DNI o código..." className="flex-1 bg-transparent outline-none text-sm" style={{ color: '#0F172A' }} /></div>
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-1 p-1 rounded-xl" style={{ backgroundColor: '#E2E8F0' }}>{([{ id: 'activos', label: 'Activos' }, { id: 'inactivos', label: 'Inactivos' }, { id: 'borrados', label: 'Borrados' }] as { id: ResidentStatus; label: string }[]).map((status) => <button key={status.id} type="button" onClick={() => { setResidentStatus(status.id); setSelectedResident(null); }} className="px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-all" style={{ backgroundColor: residentStatus === status.id ? '#FFFFFF' : 'transparent', color: residentStatus === status.id ? '#065F46' : '#64748B', boxShadow: residentStatus === status.id ? '0 1px 2px rgba(15,23,42,0.08)' : 'none' }}>{status.label}</button>)}</div>{residentActionError && <p className="text-xs font-medium" style={{ color: '#B91C1C' }}>{residentActionError}</p>}</div>
            {filteredResidents.length === 0 ? <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Users size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm" style={{ color: '#475569' }}>No hay residentes en esta vista.</p></div> : <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{pageResidents.map((resident) => <div key={resident.id} onClick={() => setSelectedResident(resident)} className="rounded-xl p-5 cursor-pointer transition-all hover:shadow-md" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3 min-w-0"><div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: resident.borrado_at ? '#FEF2F2' : '#ECFDF5' }}><User size={21} style={{ color: resident.borrado_at ? '#DC2626' : '#047857' }} /></div><div className="min-w-0"><p className="font-semibold text-sm truncate" style={{ color: '#0F172A' }}>{resident.nombre} {resident.apellidos}</p><p className="text-xs" style={{ color: '#047857' }}>{resident.codigo || 'Sin código'}</p><span className="mt-0.5 inline-block text-xs px-2 py-0.5 rounded-md font-medium" style={{ backgroundColor: resident.borrado_at ? '#FEF2F2' : resident.activo ? '#F0FDF4' : '#FFF7ED', color: resident.borrado_at ? '#DC2626' : resident.activo ? '#16A34A' : '#C2410C' }}>{resident.borrado_at ? 'Borrado' : resident.activo ? 'Activo' : 'Inactivo'}</span></div></div><div className="flex items-center gap-1 flex-shrink-0">{moduleCanEdit && resident.borrado_at ? <button type="button" title="Restaurar expediente" aria-label="Restaurar expediente" onClick={(event) => { event.stopPropagation(); requestRestoreResident(resident); }} className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors" style={{ backgroundColor: '#ECFDF5', color: '#047857' }}><RotateCcw size={13} />Restaurar</button> : moduleCanEdit && !resident.borrado_at && <><button type="button" title={resident.activo ? 'Marcar como inactivo' : 'Marcar como activo'} aria-label={resident.activo ? 'Marcar como inactivo' : 'Marcar como activo'} disabled={residentActionId === resident.id} onClick={(event) => { event.stopPropagation(); handleToggleResidentActivo(resident); }} className="p-1.5 rounded-lg cursor-pointer transition-colors disabled:opacity-50 hover:bg-slate-100">{resident.activo ? <ToggleRight size={19} style={{ color: '#16A34A' }} /> : <ToggleLeft size={19} style={{ color: '#C2410C' }} />}</button><button type="button" title="Enviar a la papelera" aria-label="Enviar expediente a la papelera" onClick={(event) => { event.stopPropagation(); deleteResident(resident); }} className="p-1.5 rounded-lg cursor-pointer transition-colors hover:bg-red-50"><Trash2 size={15} style={{ color: '#DC2626' }} /></button></>}<ChevronLeft size={16} className="rotate-180" style={{ color: '#CBD5E1' }} /></div></div><div className="mt-4 flex flex-wrap gap-2"><span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F0FDF4', color: '#166534' }}>{centerName(resident.centro_id)}</span>{resident.habitacion && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Habitación {resident.habitacion}</span>}</div></div>)}</div>
            {totalResidentPages > 1 && <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
              {Array.from({ length: totalResidentPages }, (_, index) => index + 1).map((pageNumber) => (
                <button key={pageNumber} type="button" onClick={() => setResidentPage(pageNumber)} className="w-9 h-9 rounded-lg text-xs font-semibold cursor-pointer transition-all" style={{ backgroundColor: pageNumber === currentPage ? '#047857' : '#FFFFFF', color: pageNumber === currentPage ? '#FFFFFF' : '#475569', border: '1px solid ' + (pageNumber === currentPage ? '#047857' : '#E2E8F0') }}>{pageNumber}</button>
              ))}
            </div>}
          </>
          }
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><button onClick={() => setSelectedResident(null)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#475569', border: '1px solid #E2E8F0' }}><ChevronLeft size={14} />Volver a residentes</button><div className="flex items-center gap-2">{moduleCanEdit && selectedResident.borrado_at ? <button onClick={() => requestRestoreResident(selectedResident)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' }}><RotateCcw size={14} />Restaurar expediente</button> : moduleCanEdit && <><button onClick={() => handleToggleResidentActivo(selectedResident)} disabled={residentActionId === selectedResident.id} title={selectedResident.activo ? 'Marcar como inactivo' : 'Marcar como activo'} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#FFFFFF', color: selectedResident.activo ? '#C2410C' : '#16A34A', border: '1px solid #E2E8F0' }}>{selectedResident.activo ? <ToggleLeft size={14} /> : <ToggleRight size={14} />}{selectedResident.activo ? 'Marcar inactivo' : 'Marcar activo'}</button><button onClick={() => { setDerivacionError(''); setShowDerivacion(true); }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-bold cursor-pointer shadow-sm" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}><Ambulance size={15} />Derivación</button><button onClick={() => openResidentForm(selectedResident)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#0369A1', border: '1px solid #BFDBFE' }}><Pencil size={14} />Editar ficha</button><button onClick={() => deleteResident(selectedResident)} className="p-2 rounded-lg cursor-pointer" style={{ backgroundColor: '#FEF2F2', color: '#DC2626' }} title="Enviar a la papelera"><Trash2 size={15} /></button></>}</div></div>
            <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex flex-wrap items-center gap-4"><div className="w-14 h-14 rounded-2xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}><User size={26} style={{ color: '#047857' }} /></div><div><h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>{selectedResident.nombre} {selectedResident.apellidos}</h2><div className="flex flex-wrap gap-2 mt-1"><span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#ECFDF5', color: '#047857' }}>{centerName(selectedResident.centro_id)}</span>{selectedResident.habitacion && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Habitación {selectedResident.habitacion}</span>}{selectedResident.dni && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>DNI {selectedResident.dni}</span>}</div></div></div></div>
            {activeTab === 'residentes' ? <ResidentSummary resident={selectedResident} centerName={centerName(selectedResident.centro_id)} /> : activeTab === 'seguimiento_diario' ? <CrmResidenciasSeguimientoModule residentes={residentes} residentId={selectedResident.id} canEdit={moduleCanEdit} /> : activeTab === 'documentos' ? <CrmResidenciasDocumentosModule residenteId={selectedResident.id} canEdit={moduleCanEdit} /> : activePestana ? <RecordModule residentId={selectedResident.id} tab={activePestana} canEdit={moduleCanEdit} /> : null}
          </div>
        )}
      </main>

      {showNotaPicker && <NotaResidentPicker residentes={residentes} search={notaSearch} setSearch={setNotaSearch} centerName={centerName} onSelect={openNotaForResident} onClose={() => setShowNotaPicker(false)} />}
      {showNotaModal && notaResident && <NotaModal residentName={`${notaResident.nombre} ${notaResident.apellidos}`} texto={notaTexto} setTexto={setNotaTexto} saving={notaSaving} error={notaError} onClose={() => setShowNotaModal(false)} onSave={saveNota} />}
      {showResidentForm && <ResidentForm fields={residentFields} form={residentForm} setForm={setResidentForm} centros={centros} onClose={() => setShowResidentForm(false)} onSave={saveResident} saving={residentSaving} error={residentError} editing={Boolean(editingResident)} />}
      {showDerivacion && <DerivacionModal onClose={() => { if (!derivacionLoading) setShowDerivacion(false); }} onConfirm={handleCreateDerivacion} loading={derivacionLoading} error={derivacionError} />}
      {deleteResidentTarget && <DeleteResidentModal residentName={`${deleteResidentTarget.nombre} ${deleteResidentTarget.apellidos}`} loading={deleteLoading} error={deleteError} onClose={() => { if (!deleteLoading) setDeleteResidentTarget(null); }} onConfirm={handleConfirmDeleteResident} />}
      {restoreResidentTarget && <RestoreResidentModal residentName={`${restoreResidentTarget.nombre} ${restoreResidentTarget.apellidos}`} loading={restoreLoading} error={restoreError} onClose={() => { if (!restoreLoading) setRestoreResidentTarget(null); }} onConfirm={handleConfirmRestoreResident} />}
    </div>
  );
}

function DeleteResidentModal({ residentName, loading, error, onClose, onConfirm }: { residentName: string; loading: boolean; error: string; onClose: () => void; onConfirm: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  return <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)' }}>
    <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ backgroundColor: '#991B1B' }}><div className="flex items-center gap-3"><Trash2 size={20} className="text-white" /><div><h3 className="font-bold text-white">Eliminar expediente</h3><p className="text-xs" style={{ color: '#FECACA' }}>Esta acción no se puede deshacer</p></div></div><button onClick={onClose} className="p-1.5 rounded-lg cursor-pointer" style={{ color: '#FFFFFF' }}><X size={17} /></button></div>
      <div className="p-5 space-y-4">
        <p className="text-sm leading-relaxed" style={{ color: '#334155' }}>Se eliminará el expediente de <strong>{residentName}</strong> junto con todos sus datos relacionados. Esta acción quedará registrada.</p>
        <div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de fichaje</label><input autoFocus type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Introduce un PIN de la intranet" className="w-full rounded-lg px-3 py-2.5 text-center text-lg tracking-[0.35em] outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /><p className="text-xs mt-1.5" style={{ color: '#64748B' }}>Puede ser el PIN de cualquier persona activa de la intranet.</p></div>
        {error && <div className="rounded-lg px-3 py-2 text-xs" style={{ color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>{error}</div>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => onConfirm(pin)} disabled={loading || pin.length < 4} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}>{loading ? <Clock size={14} className="animate-spin" /> : <Trash2 size={14} />}{loading ? 'Eliminando...' : 'Confirmar eliminación'}</button></div>
      </div>
    </div>
  </div>;
}

function RestoreResidentModal({ residentName, loading, error, onClose, onConfirm }: { residentName: string; loading: boolean; error: string; onClose: () => void; onConfirm: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  return <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.55)' }}>
    <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}>
      <div className="px-5 py-4 flex items-center justify-between" style={{ backgroundColor: '#047857' }}><div className="flex items-center gap-3"><RotateCcw size={20} className="text-white" /><div><h3 className="font-bold text-white">Restaurar expediente</h3><p className="text-xs" style={{ color: '#D1FAE5' }}>Volverá a la lista de activos</p></div></div><button onClick={onClose} className="p-1.5 rounded-lg cursor-pointer" style={{ color: '#FFFFFF' }}><X size={17} /></button></div>
      <div className="p-5 space-y-4">
        <p className="text-sm leading-relaxed" style={{ color: '#334155' }}>Se restaurará el expediente de <strong>{residentName}</strong> con todos sus datos. Esta acción quedará registrada.</p>
        <div><label className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>PIN de fichaje</label><input autoFocus type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Introduce un PIN de la intranet" className="w-full rounded-lg px-3 py-2.5 text-center text-lg tracking-[0.35em] outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /><p className="text-xs mt-1.5" style={{ color: '#64748B' }}>Puede ser el PIN de cualquier persona activa de la intranet.</p></div>
        {error && <div className="rounded-lg px-3 py-2 text-xs" style={{ color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}>{error}</div>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={() => onConfirm(pin)} disabled={loading || pin.length < 4} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}>{loading ? <Clock size={14} className="animate-spin" /> : <RotateCcw size={14} />}{loading ? 'Restaurando...' : 'Confirmar restauración'}</button></div>
      </div>
    </div>
  </div>;
}

function NotaResidentPicker({ residentes, search, setSearch, centerName, onSelect, onClose }: { residentes: Residente[]; search: string; setSearch: (value: string) => void; centerName: (id: string | null) => string; onSelect: (resident: Residente) => void; onClose: () => void }) {
  const query = search.trim().toLowerCase();
  const results = residentes.filter((resident) => resident.activo && (!query || `${resident.nombre} ${resident.apellidos} ${resident.dni ?? ''} ${resident.codigo ?? ''}`.toLowerCase().includes(query)));
  return <div className="fixed inset-0 z-[115] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-4"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Añadir nota</h3><p className="text-xs mt-0.5" style={{ color: '#64748B' }}>Selecciona el residente de la nota.</p></div><button onClick={onClose} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><div className="flex items-center gap-2 px-3 py-2 rounded-xl mb-3" style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}><Search size={15} style={{ color: '#94A3B8' }} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, DNI o código..." className="flex-1 bg-transparent outline-none text-sm" style={{ color: '#0F172A' }} /></div><div className="max-h-80 overflow-y-auto space-y-1">{results.length === 0 ? <p className="text-sm text-center py-6" style={{ color: '#94A3B8' }}>No hay residentes que coincidan.</p> : results.map((resident) => <button key={resident.id} type="button" onClick={() => onSelect(resident)} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer hover:bg-emerald-50"><span className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#ECFDF5' }}><User size={17} style={{ color: '#047857' }} /></span><span className="min-w-0"><span className="block text-sm font-medium truncate" style={{ color: '#0F172A' }}>{resident.nombre} {resident.apellidos}</span><span className="block text-[11px]" style={{ color: '#64748B' }}>{centerName(resident.centro_id)}</span></span></button>)}</div></div></div>;
}

function NotaModal({ residentName, texto, setTexto, saving, error, onClose, onSave }: { residentName: string; texto: string; setTexto: (value: string) => void; saving: boolean; error: string; onClose: () => void; onSave: () => void }) {
  return <div className="fixed inset-0 z-[115] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.5)' }}><div className="w-full max-w-md rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-4"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>Añadir nota</h3><p className="text-xs mt-0.5" style={{ color: '#64748B' }}>{residentName}</p></div><button onClick={onClose} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><textarea autoFocus rows={5} value={texto} onChange={(event) => setTexto(event.target.value)} placeholder="Escribe la nota sobre el residente..." className="w-full rounded-lg px-3 py-2 text-sm outline-none resize-y" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} />{error && <p className="text-xs mt-3" style={{ color: '#DC2626' }}>{error}</p>}<div className="flex justify-end gap-2 mt-5"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={onSave} disabled={saving || !texto.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><StickyNote size={14} />{saving ? 'Guardando...' : 'Guardar nota'}</button></div></div></div>;
}

function ResidentSummary({ resident, centerName }: { resident: Residente; centerName: string }) {
  const items = [['Código', resident.codigo], ['DNI/NIE', resident.dni], ['CIP / tarjeta sanitaria', resident.cip_aut], ['Sexo', resident.sexo], ['Estado civil', resident.estado_civil], ['Fecha de nacimiento', resident.fecha_nacimiento], ['Lugar de nacimiento', resident.lugar_nacimiento], ['Tipología', resident.tipologia], ['Habitación', resident.habitacion], ['Cama', resident.cama], ['Fecha de ingreso', resident.fecha_ingreso], ['Centro', centerName]];
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4"><div className="rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-center gap-2 mb-4"><User size={16} style={{ color: '#047857' }} /><h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>Datos generales</h3></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{items.map(([label, value]) => <div key={label}><p className="text-[11px]" style={{ color: '#94A3B8' }}>{label}</p><p className="text-sm font-medium" style={{ color: '#334155' }}>{value || 'Sin datos'}</p></div>)}</div></div><div className="rounded-xl p-5" style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}><div className="flex items-center gap-2 mb-3"><HeartPulse size={17} style={{ color: '#047857' }} /><h3 className="font-bold text-sm" style={{ color: '#065F46' }}>Expediente residencial</h3></div><p className="text-sm leading-relaxed" style={{ color: '#166534' }}>Utiliza las pestañas superiores para registrar contactos, estancias, documentación, información médica, tratamientos, cuidados, valoraciones, reuniones e incidencias. Cada sección conserva su propio historial.</p></div></div>;
}

function ResidentForm({ fields, form, setForm, centros, onClose, onSave, saving, error, editing }: { fields: FieldDef[]; form: Record<string, unknown>; setForm: (next: Record<string, unknown>) => void; centros: Centro[]; onClose: () => void; onSave: () => void; saving: boolean; error: string; editing: boolean }) {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }}><div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-5"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editing ? 'Editar residente' : 'Nuevo residente'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>Datos principales del expediente</p></div><button onClick={onClose} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><div className="grid grid-cols-1 md:grid-cols-2 gap-4"><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Centro</span><select value={String(form.centro_id ?? '')} onChange={(event) => setForm({ ...form, centro_id: event.target.value || null })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }}><option value="">Sin centro</option>{centros.map((center) => <option key={center.id} value={center.id}>{center.nombre}</option>)}</select></label>{fields.map((field) => {
    const value = String(form[field.key] ?? '');
    const currentOption = value && field.options && !field.options.some((option) => option.value === value) ? [{ value, label: `${value} (actual)` }] : [];
    return <label key={field.key}><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>{field.label}{field.required ? ' *' : ''}</span>{field.type === 'select' ? <select value={value} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }}><option value="">Sin asignar</option>{currentOption.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}{(field.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : <input type={field.type ?? 'text'} value={value} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} />}</label>;
  })}</div>{error && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{error}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={onSave} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Save size={14} />{saving ? 'Guardando...' : 'Guardar residente'}</button></div></div></div>;
}
