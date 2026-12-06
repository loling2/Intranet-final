import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BedDouble,
  Building2,
  CalendarDays,
  CheckCircle2,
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
  ShieldAlert,
  Stethoscope,
  Trash2,
  User,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import ProfileSwitcher, { type ProfileOption } from './ProfileSwitcher';
import ChangePasswordModal from './ChangePasswordModal';
import SocietySwitcher from '../SocietySwitcher';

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
}

interface Centro { id: string; nombre: string; }

type FieldType = 'text' | 'textarea' | 'date' | 'number' | 'checkbox' | 'datetime-local';

interface FieldDef {
  key: string;
  label: string;
  type?: FieldType;
  required?: boolean;
  placeholder?: string;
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
  general: 'Expediente general',
  medico: 'Área médica',
  enfermeria: 'Enfermería y cuidados',
  profesionales: 'Áreas profesionales',
  interdisciplinar: 'Trabajo interdisciplinar',
};

const text = (key: string, label: string, required = false, placeholder?: string): FieldDef => ({ key, label, required, placeholder });
const areaText = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'textarea', required });
const date = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'date', required });
const dateTime = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'datetime-local', required });
const number = (key: string, label: string, required = false): FieldDef => ({ key, label, type: 'number', required });
const check = (key: string, label: string): FieldDef => ({ key, label, type: 'checkbox' });

function definitionForTab(key: string): RecordDefinition | null {
  const observations = (area: string): RecordDefinition => ({
    table: 'crm_residencias_observaciones',
    fixed: { seccion: area },
    fields: [areaText('texto', 'Información y observaciones', true), text('autor_area', 'Profesional o área')],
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
  const definition = definitionForTab(tab.clave);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});

  const loadRows = useCallback(async () => {
    if (!definition) { setLoading(false); return; }
    setLoading(true);
    setError('');
    let query = supabase.from(definition.table).select('*').eq('residente_id', residentId);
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
            </div>
          ))}
        </div>
      )}
      {showForm && <RecordForm definition={definition} tabName={tab.nombre} form={form} setForm={setForm} onClose={() => setShowForm(false)} onSave={handleSave} saving={saving} error={error} editing={Boolean(editingId)} />}
    </div>
  );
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

export default function CrmResidenciasPanel({ email, onLogout, onNavigateEmployee, availableProfiles, onNavigateProfile }: CrmResidenciasPanelProps) {
  const [pestanas, setPestanas] = useState<CrmResidenciasPestana[]>([]);
  const [residentes, setResidentes] = useState<Residente[]>([]);
  const [centros, setCentros] = useState<Centro[]>([]);
  const [activeTab, setActiveTab] = useState('residentes');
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

  const loadData = useCallback(async () => {
    setLoading(true);
    const [{ data: tabData, error: tabError }, { data: residentData, error: residentErrorData }, { data: centerData }] = await Promise.all([
      supabase.from('crm_residencias_pestanas').select('id, clave, nombre, seccion, orden').eq('activo', true).order('orden'),
      supabase.from('crm_residencias_residentes').select('id, centro_id, nombre, apellidos, codigo, dni, numero_seguridad_social, cip_aut, tipologia, estado_civil, lugar_nacimiento, sexo, fecha_nacimiento, habitacion, cama, fecha_ingreso, activo').order('apellidos').order('nombre'),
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
        const roles = [profile?.role, ...(profile?.roles ?? [])];
        setModuleCanEdit(roles.some((role) => role === 'crm_residencias' || role === 'admin' || role === 'rrhh'));
      });
    });
  }, [loadData]);

  const groupedTabs = useMemo(() => {
    const map = new Map<string, CrmResidenciasPestana[]>();
    for (const tab of pestanas) map.set(tab.seccion, [...(map.get(tab.seccion) ?? []), tab]);
    return Array.from(map.entries());
  }, [pestanas]);

  const filteredResidents = useMemo(() => {
    const value = search.trim().toLowerCase();
    return residentes.filter((resident) => resident.activo && (!value || `${resident.nombre} ${resident.apellidos} ${resident.dni ?? ''} ${resident.codigo ?? ''}`.toLowerCase().includes(value)));
  }, [residentes, search]);

  const activePestana = pestanas.find((tab) => tab.clave === activeTab) ?? null;
  const centerName = (id: string | null) => centros.find((center) => center.id === id)?.nombre ?? 'Sin centro';

  const residentFields: FieldDef[] = [text('nombre', 'Nombre', true), text('apellidos', 'Apellidos'), text('codigo', 'Código de residente'), text('dni', 'DNI/NIE'), text('numero_seguridad_social', 'Número de Seguridad Social'), text('cip_aut', 'CIP / tarjeta sanitaria'), text('tipologia', 'Tipología'), text('estado_civil', 'Estado civil'), text('lugar_nacimiento', 'Lugar de nacimiento'), text('sexo', 'Sexo'), date('fecha_nacimiento', 'Fecha de nacimiento'), text('habitacion', 'Habitación'), text('cama', 'Cama'), date('fecha_ingreso', 'Fecha de ingreso')];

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

  const deleteResident = async (resident: Residente) => {
    if (!moduleCanEdit || !window.confirm(`¿Quieres eliminar el expediente de ${resident.nombre} ${resident.apellidos}?`)) return;
    const { error } = await supabase.from('crm_residencias_residentes').delete().eq('id', resident.id);
    if (error) setLoadError('No se pudo eliminar el expediente.');
    else { setSelectedResident(null); await loadData(); }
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
          <div className="flex items-center gap-2"><SocietySwitcher textColor="#D1FAE5" bgColor="rgba(255,255,255,0.08)" borderColor="rgba(255,255,255,0.12)" /><div className="hidden lg:block text-right"><p className="text-white text-xs">{email}</p><p className="text-white/60 text-xs">CRM-Residencias</p></div><button onClick={onLogout} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF' }}><LogOut size={13} /><span className="hidden sm:inline">Cerrar sesión</span></button><button onClick={() => setShowChangePassword(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#D1FAE5' }}><KeyRound size={13} /><span className="hidden lg:inline">Cambiar contraseña</span></button></div>
        </div>
      </header>

      <main className="max-w-screen-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="space-y-4 mb-6">
          {groupedTabs.map(([section, tabs]) => <div key={section}><p className="text-[11px] font-semibold uppercase tracking-wider mb-2" style={{ color: '#94A3B8' }}>{SECTION_LABELS[section] ?? section}</p><div className="flex flex-wrap gap-1 p-1 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>{tabs.map((tab) => <button key={tab.clave} onClick={() => { setActiveTab(tab.clave); if (tab.clave === 'residentes') setSelectedResident(null); }} className="px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-all" style={{ backgroundColor: activeTab === tab.clave ? '#047857' : 'transparent', color: activeTab === tab.clave ? '#FFFFFF' : '#64748B' }}>{tab.nombre}</button>)}</div></div>)}
        </div>

        {loading ? <LoadingState /> : loadError ? <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA' }}><p className="text-sm" style={{ color: '#B91C1C' }}>{loadError}</p></div> : !selectedResident ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>{activeTab === 'residentes' ? 'Residentes' : activePestana?.nombre}</h2><p className="text-sm" style={{ color: '#64748B' }}>{activeTab === 'residentes' ? 'Selecciona un residente para abrir su expediente completo.' : 'Selecciona un residente para introducir información en esta pestaña.'}</p></div>{moduleCanEdit && <button onClick={() => openResidentForm()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Plus size={14} />Nuevo residente</button>}</div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Search size={16} style={{ color: '#64748B' }} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, DNI o código..." className="flex-1 bg-transparent outline-none text-sm" style={{ color: '#0F172A' }} /></div>
            {filteredResidents.length === 0 ? <div className="rounded-xl p-10 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><Users size={30} className="mx-auto mb-3" style={{ color: '#CBD5E1' }} /><p className="text-sm" style={{ color: '#475569' }}>No hay residentes registrados.</p></div> : <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{filteredResidents.map((resident) => <div key={resident.id} onClick={() => setSelectedResident(resident)} className="rounded-xl p-5 cursor-pointer transition-all hover:shadow-md" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3 min-w-0"><div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}><User size={21} style={{ color: '#047857' }} /></div><div className="min-w-0"><p className="font-semibold text-sm truncate" style={{ color: '#0F172A' }}>{resident.nombre} {resident.apellidos}</p><p className="text-xs" style={{ color: '#047857' }}>{resident.codigo || 'Sin código'}</p></div></div><ChevronLeft size={16} className="rotate-180" style={{ color: '#CBD5E1' }} /></div><div className="mt-4 flex flex-wrap gap-2"><span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F0FDF4', color: '#166534' }}>{centerName(resident.centro_id)}</span>{resident.habitacion && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Habitación {resident.habitacion}</span>}</div></div>)}</div>}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><button onClick={() => setSelectedResident(null)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#475569', border: '1px solid #E2E8F0' }}><ChevronLeft size={14} />Volver a residentes</button><div className="flex items-center gap-2">{moduleCanEdit && <button onClick={() => openResidentForm(selectedResident)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#FFFFFF', color: '#0369A1', border: '1px solid #BFDBFE' }}><Pencil size={14} />Editar ficha</button>}{moduleCanEdit && <button onClick={() => deleteResident(selectedResident)} className="p-2 rounded-lg cursor-pointer" style={{ backgroundColor: '#FEF2F2', color: '#DC2626' }} title="Eliminar expediente"><Trash2 size={15} /></button>}</div></div>
            <div className="rounded-2xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex flex-wrap items-center gap-4"><div className="w-14 h-14 rounded-2xl flex items-center justify-center" style={{ backgroundColor: '#ECFDF5' }}><User size={26} style={{ color: '#047857' }} /></div><div><h2 className="text-xl font-bold" style={{ color: '#0F172A' }}>{selectedResident.nombre} {selectedResident.apellidos}</h2><div className="flex flex-wrap gap-2 mt-1"><span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#ECFDF5', color: '#047857' }}>{centerName(selectedResident.centro_id)}</span>{selectedResident.habitacion && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Habitación {selectedResident.habitacion}</span>}{selectedResident.dni && <span className="text-xs px-2 py-1 rounded-md" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>DNI {selectedResident.dni}</span>}</div></div></div></div>
            {activeTab === 'residentes' ? <ResidentSummary resident={selectedResident} centerName={centerName(selectedResident.centro_id)} /> : activePestana ? <RecordModule residentId={selectedResident.id} tab={activePestana} canEdit={moduleCanEdit} /> : null}
          </div>
        )}
      </main>

      {showResidentForm && <ResidentForm fields={residentFields} form={residentForm} setForm={setResidentForm} centros={centros} onClose={() => setShowResidentForm(false)} onSave={saveResident} saving={residentSaving} error={residentError} editing={Boolean(editingResident)} />}
    </div>
  );
}

function ResidentSummary({ resident, centerName }: { resident: Residente; centerName: string }) {
  const items = [['Código', resident.codigo], ['DNI/NIE', resident.dni], ['CIP / tarjeta sanitaria', resident.cip_aut], ['Sexo', resident.sexo], ['Estado civil', resident.estado_civil], ['Fecha de nacimiento', resident.fecha_nacimiento], ['Lugar de nacimiento', resident.lugar_nacimiento], ['Tipología', resident.tipologia], ['Habitación', resident.habitacion], ['Cama', resident.cama], ['Fecha de ingreso', resident.fecha_ingreso], ['Centro', centerName]];
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4"><div className="rounded-xl p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}><div className="flex items-center gap-2 mb-4"><User size={16} style={{ color: '#047857' }} /><h3 className="font-bold text-sm" style={{ color: '#0F172A' }}>Datos generales</h3></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{items.map(([label, value]) => <div key={label}><p className="text-[11px]" style={{ color: '#94A3B8' }}>{label}</p><p className="text-sm font-medium" style={{ color: '#334155' }}>{value || 'Sin datos'}</p></div>)}</div></div><div className="rounded-xl p-5" style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}><div className="flex items-center gap-2 mb-3"><HeartPulse size={17} style={{ color: '#047857' }} /><h3 className="font-bold text-sm" style={{ color: '#065F46' }}>Expediente residencial</h3></div><p className="text-sm leading-relaxed" style={{ color: '#166534' }}>Utiliza las pestañas superiores para registrar contactos, estancias, documentación, información médica, tratamientos, cuidados, valoraciones, reuniones e incidencias. Cada sección conserva su propio historial.</p></div></div>;
}

function ResidentForm({ fields, form, setForm, centros, onClose, onSave, saving, error, editing }: { fields: FieldDef[]; form: Record<string, unknown>; setForm: (next: Record<string, unknown>) => void; centros: Centro[]; onClose: () => void; onSave: () => void; saving: boolean; error: string; editing: boolean }) {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }}><div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 shadow-2xl" style={{ backgroundColor: '#FFFFFF' }}><div className="flex items-center justify-between mb-5"><div><h3 className="font-bold text-base" style={{ color: '#0F172A' }}>{editing ? 'Editar residente' : 'Nuevo residente'}</h3><p className="text-xs mt-1" style={{ color: '#64748B' }}>Datos principales del expediente</p></div><button onClick={onClose} className="p-2 rounded-lg cursor-pointer hover:bg-slate-100"><X size={16} style={{ color: '#64748B' }} /></button></div><div className="grid grid-cols-1 md:grid-cols-2 gap-4"><label><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>Centro</span><select value={String(form.centro_id ?? '')} onChange={(event) => setForm({ ...form, centro_id: event.target.value || null })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }}><option value="">Sin centro</option>{centros.map((center) => <option key={center.id} value={center.id}>{center.nombre}</option>)}</select></label>{fields.map((field) => <label key={field.key}><span className="block text-xs font-semibold mb-1.5" style={{ color: '#475569' }}>{field.label}{field.required ? ' *' : ''}</span><input type={field.type ?? 'text'} value={String(form[field.key] ?? '')} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} className="w-full px-3 py-2 rounded-lg text-sm outline-none" style={{ border: '1px solid #CBD5E1', color: '#0F172A', backgroundColor: '#F8FAFC' }} /></label>)}</div>{error && <p className="text-xs mt-4" style={{ color: '#DC2626' }}>{error}</p>}<div className="flex justify-end gap-2 mt-6"><button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer" style={{ backgroundColor: '#F1F5F9', color: '#475569' }}>Cancelar</button><button onClick={onSave} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60" style={{ backgroundColor: '#047857', color: '#FFFFFF' }}><Save size={14} />{saving ? 'Guardando...' : 'Guardar residente'}</button></div></div></div>;
}
