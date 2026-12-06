/*
# Estructura inicial de CRM-Residencias

1. Objetivo
- Crear un perfil de datos independiente para gestionar expedientes de residentes.
- Mantener intactas las tablas, pantallas y permisos del CRM actual.
- Preparar una base normalizada para que la siguiente fase pueda construir la interfaz con el mismo estilo visual de la aplicación.

2. Nuevas tablas de configuración y permisos
- `crm_residencias_perfiles`: perfil raíz CRM-Residencias.
- `crm_residencias_pestanas`: catálogo de pestañas y áreas del expediente.
- `crm_residencias_roles_profesionales`: perfiles profesionales como médico, psicólogo, enfermería, gerocultor y administración.
- `crm_residencias_permisos`: permisos de ver, crear, editar y borrar por perfil profesional y pestaña.
- `crm_residencias_usuario_roles`: asignación de perfiles profesionales a usuarios autenticados.

3. Nuevas tablas de expediente
- `crm_residencias_residentes`: ficha principal, identificación, habitación, cama, fechas y centro.
- `crm_residencias_contactos`: familiares, tutores, curadores y contactos.
- `crm_residencias_direcciones`: domicilios y teléfonos del residente o de sus contactos.
- `crm_residencias_estancias`: historial de residencia, hospital, ausencia, baja y fallecimiento.
- `crm_residencias_datos_adicionales`: contrato, pagador, representante legal, grupos, consentimientos y seguros.
- `crm_residencias_enseres`: entregas y salidas de enseres personales.
- `crm_residencias_documentos`: índice de documentos y futura vinculación con almacenamiento privado.
- `crm_residencias_observaciones`: observaciones generales y por área.
- `crm_residencias_informes_medicos`: antecedentes, alergias, medicación, dieta, pruebas y estado actual.
- `crm_residencias_tratamientos`: tratamientos y medicamentos prescritos.
- `crm_residencias_tratamiento_horarios`: dosis y horas programadas de cada tratamiento.
- `crm_residencias_sujeciones`: historial de sujeciones, medidas previas, autorización y consentimiento.
- `crm_residencias_valoraciones`: escalas, respuestas, puntuaciones y valoraciones profesionales.
- `crm_residencias_seguimientos`: evolución y comunicaciones de las distintas áreas profesionales.
- `crm_residencias_controles`: tensión, peso, pulso, temperatura, saturación y otros controles.
- `crm_residencias_cuidados`: tareas, cuidados y estado de realización.
- `crm_residencias_reuniones`: reuniones interdisciplinares y planes de atención.
- `crm_residencias_reunion_participantes`: profesionales participantes en cada reunión.
- `crm_residencias_actividades`: actividades y actuaciones profesionales.
- `crm_residencias_incidencias`: incidencias del expediente y su resolución.

4. Seguridad
- Todas las tablas nuevas tienen RLS activado.
- Solo usuarios autenticados pueden acceder a este módulo.
- Administración y RRHH gestionan la configuración y tienen acceso global.
- El resto de usuarios solo accede según su perfil profesional y las pestañas autorizadas.
- Se crean políticas separadas para SELECT, INSERT, UPDATE y DELETE.
- No se concede acceso al rol `anon`.

5. Compatibilidad y datos
- No se modifica ninguna tabla CRM existente.
- No se modifica ningún dato de residentes del CRM actual.
- Las relaciones con `centros` y `auth.users` solo sirven para enlazar el nuevo módulo con la organización y los usuarios existentes.
- Los catálogos iniciales se insertan de forma idempotente para poder repetir la migración sin duplicados.
*/

CREATE TABLE IF NOT EXISTS public.crm_residencias_perfiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,
  nombre text NOT NULL,
  descripcion text NOT NULL DEFAULT '',
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_pestanas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), perfil_id uuid NOT NULL REFERENCES public.crm_residencias_perfiles(id) ON DELETE CASCADE,
  clave text NOT NULL, nombre text NOT NULL, seccion text NOT NULL, orden integer NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (perfil_id, clave)
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_roles_profesionales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), perfil_id uuid NOT NULL REFERENCES public.crm_residencias_perfiles(id) ON DELETE CASCADE,
  codigo text NOT NULL, nombre text NOT NULL, descripcion text NOT NULL DEFAULT '', activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (perfil_id, codigo)
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_permisos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), perfil_id uuid NOT NULL REFERENCES public.crm_residencias_perfiles(id) ON DELETE CASCADE,
  rol_profesional_id uuid NOT NULL REFERENCES public.crm_residencias_roles_profesionales(id) ON DELETE CASCADE,
  pestana_id uuid NOT NULL REFERENCES public.crm_residencias_pestanas(id) ON DELETE CASCADE,
  puede_ver boolean NOT NULL DEFAULT false, puede_crear boolean NOT NULL DEFAULT false,
  puede_editar boolean NOT NULL DEFAULT false, puede_borrar boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (rol_profesional_id, pestana_id)
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_usuario_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), perfil_id uuid NOT NULL REFERENCES public.crm_residencias_perfiles(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rol_profesional_id uuid NOT NULL REFERENCES public.crm_residencias_roles_profesionales(id) ON DELETE CASCADE,
  activo boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (perfil_id, usuario_id, rol_profesional_id)
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_residentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), centro_id uuid REFERENCES public.centros(id) ON DELETE SET NULL,
  codigo text, nombre text NOT NULL, apellidos text NOT NULL DEFAULT '', dni text, numero_seguridad_social text,
  cip_aut text, tipologia text, estado_civil text, lugar_nacimiento text, sexo text, fecha_nacimiento date,
  habitacion text, cama text, fecha_ingreso date, fecha_ultimo_ingreso date, fecha_baja date,
  activo boolean NOT NULL DEFAULT true, foto_path text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_residencias_residentes_codigo_key ON public.crm_residencias_residentes (lower(codigo)) WHERE codigo IS NOT NULL AND btrim(codigo) <> '';
CREATE INDEX IF NOT EXISTS crm_residencias_residentes_centro_idx ON public.crm_residencias_residentes (centro_id, activo);
CREATE INDEX IF NOT EXISTS crm_residencias_residentes_nombre_idx ON public.crm_residencias_residentes (lower(apellidos), lower(nombre));
CREATE TABLE IF NOT EXISTS public.crm_residencias_contactos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  nombre text NOT NULL, numero_identificacion text, fecha_nacimiento date, sexo text, edad integer, parentesco text,
  es_curador boolean NOT NULL DEFAULT false, es_tutor boolean NOT NULL DEFAULT false, profesion text, situacion_laboral text,
  observaciones text, es_principal boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_contactos_residente_idx ON public.crm_residencias_contactos (residente_id, es_principal);
CREATE TABLE IF NOT EXISTS public.crm_residencias_direcciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  contacto_id uuid REFERENCES public.crm_residencias_contactos(id) ON DELETE CASCADE, tipo text NOT NULL DEFAULT 'residente',
  domicilio text, pais text, provincia text, municipio text, poblacion text, distrito text, codigo_postal text,
  telefono text, segundo_telefono text, movil text, fax text, email text, observaciones text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_direcciones_residente_idx ON public.crm_residencias_direcciones (residente_id, tipo);
CREATE TABLE IF NOT EXISTS public.crm_residencias_estancias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL, estado text NOT NULL, motivo text, observaciones text, fecha_fin date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_estancias_residente_fecha_idx ON public.crm_residencias_estancias (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_datos_adicionales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL UNIQUE REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  tipo_estancia text, estancia text, tipo text, edad_al_ingreso integer, tiempo_estancia text, avalista text, pagador text,
  firmante text, representante_legal text, grupo text, acepta_politica_lopd boolean, residencia_en_extranjero boolean,
  seguro_privado text, seguro_accidentes text, poliza_decesos text, compania_decesos text, tomador_decesos text,
  direccion_decesos text, telefono_decesos text, numero_nicho text, lugar_cementerio text, ciudad_cementerio text,
  provincia_cementerio text, voluntades_escritas boolean, registro_nacional text, registro_autonomico text, tanatorio text,
  observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.crm_residencias_enseres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL, firma_tipo text NOT NULL DEFAULT 'residente', observaciones text, observaciones_familia text,
  articulo text NOT NULL, cantidad_entrada integer NOT NULL DEFAULT 0, cantidad_salida integer NOT NULL DEFAULT 0,
  motivo_salida text, foto_path text, foto_verificada boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_enseres_residente_fecha_idx ON public.crm_residencias_enseres (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_documentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  categoria text NOT NULL, nombre_archivo text NOT NULL, tipo_mime text, storage_path text, fecha_documento date,
  observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_documentos_residente_categoria_idx ON public.crm_residencias_documentos (residente_id, categoria, fecha_documento DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_observaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  seccion text NOT NULL DEFAULT 'general', fecha timestamptz NOT NULL DEFAULT now(), texto text NOT NULL, autor_area text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_observaciones_residente_fecha_idx ON public.crm_residencias_observaciones (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_informes_medicos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL, medico text, familiar text, patologias text, alergias text, antecedentes text, medicacion_actual text,
  dieta text, estado_actual text, pruebas_diagnosticas text, observaciones text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_informes_medicos_residente_fecha_idx ON public.crm_residencias_informes_medicos (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_tratamientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha_inicio timestamptz NOT NULL DEFAULT now(), fecha_fin timestamptz, descripcion text NOT NULL, principio_activo text,
  via_administracion text, unidades text, pauta_especial text, sin_stock boolean NOT NULL DEFAULT false, indicacion text,
  observaciones text, activo boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_tratamientos_residente_activo_idx ON public.crm_residencias_tratamientos (residente_id, activo, fecha_inicio DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_tratamiento_horarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tratamiento_id uuid NOT NULL REFERENCES public.crm_residencias_tratamientos(id) ON DELETE CASCADE,
  hora_programada time NOT NULL, dosis numeric, unidad text, administrado boolean NOT NULL DEFAULT false, administrado_at timestamptz,
  administrado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (tratamiento_id, hora_programada)
);
CREATE INDEX IF NOT EXISTS crm_residencias_tratamiento_horarios_tratamiento_idx ON public.crm_residencias_tratamiento_horarios (tratamiento_id, hora_programada);
CREATE TABLE IF NOT EXISTS public.crm_residencias_sujeciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  desde_fecha date NOT NULL, hasta_fecha date, medidas_previas text, medidas_retirada text, tipo_sujecion text NOT NULL,
  es_autorizacion_judicial boolean NOT NULL DEFAULT false, motivo text, pautada_por text, consentimiento_familiar boolean NOT NULL DEFAULT false,
  fecha_consentimiento date, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_sujeciones_residente_fecha_idx ON public.crm_residencias_sujeciones (residente_id, desde_fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_valoraciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL, area text NOT NULL, tipo_escala text NOT NULL, puntuacion numeric, resultado text,
  respuestas jsonb NOT NULL DEFAULT '{}'::jsonb, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_valoraciones_residente_area_fecha_idx ON public.crm_residencias_valoraciones (residente_id, area, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_seguimientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha timestamptz NOT NULL DEFAULT now(), tipo_seguimiento text, area text NOT NULL, contenido text NOT NULL,
  comunicar_a_familia boolean NOT NULL DEFAULT false, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_seguimientos_residente_fecha_idx ON public.crm_residencias_seguimientos (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_controles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha_hora timestamptz NOT NULL DEFAULT now(), tipo_control text NOT NULL, valor_numerico numeric, valor_secundario numeric,
  valor_texto text, unidad text, observaciones text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_controles_residente_tipo_fecha_idx ON public.crm_residencias_controles (residente_id, tipo_control, fecha_hora DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_cuidados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha date NOT NULL DEFAULT CURRENT_DATE, tipo text NOT NULL, descripcion text NOT NULL, prioridad text, estado text NOT NULL DEFAULT 'pendiente',
  responsable_area text, completado_at timestamptz, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_cuidados_residente_estado_fecha_idx ON public.crm_residencias_cuidados (residente_id, estado, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_reuniones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  tipo_reunion text NOT NULL DEFAULT 'interdisciplinar', numero_reunion text, fecha timestamptz NOT NULL DEFAULT now(), plan_tipo text,
  fecha_plan_anterior date, fecha_revision date, vision_global text, plan_atencion text, acuerdos text, comunicaciones text,
  pruebas_diagnosticas text, revision_sujeciones text, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_reuniones_residente_fecha_idx ON public.crm_residencias_reuniones (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_reunion_participantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reunion_id uuid NOT NULL REFERENCES public.crm_residencias_reuniones(id) ON DELETE CASCADE,
  usuario_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, rol_profesional_id uuid REFERENCES public.crm_residencias_roles_profesionales(id) ON DELETE SET NULL,
  area text, valoracion text, plan_intervencion text, observaciones text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_reunion_participantes_reunion_idx ON public.crm_residencias_reunion_participantes (reunion_id);
CREATE TABLE IF NOT EXISTS public.crm_residencias_actividades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha timestamptz NOT NULL DEFAULT now(), area text NOT NULL, tipo_actividad text NOT NULL, descripcion text NOT NULL,
  estado text, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_actividades_residente_fecha_idx ON public.crm_residencias_actividades (residente_id, fecha DESC);
CREATE TABLE IF NOT EXISTS public.crm_residencias_incidencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), residente_id uuid NOT NULL REFERENCES public.crm_residencias_residentes(id) ON DELETE CASCADE,
  fecha timestamptz NOT NULL DEFAULT now(), tipo text NOT NULL, gravedad text, descripcion text NOT NULL, actuaciones text,
  estado text NOT NULL DEFAULT 'abierta', fecha_cierre timestamptz, observaciones text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_residencias_incidencias_residente_estado_fecha_idx ON public.crm_residencias_incidencias (residente_id, estado, fecha DESC);

CREATE OR REPLACE FUNCTION public.crm_residencias_es_admin_o_rrhh() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND activo = true AND (role IN ('admin','rrhh') OR COALESCE(roles, ARRAY[]::text[]) && ARRAY['admin','rrhh']::text[]));
$$;
CREATE OR REPLACE FUNCTION public.crm_residencias_tiene_permiso(p_pestana text, p_accion text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS $$
  SELECT public.crm_residencias_es_admin_o_rrhh() OR EXISTS (
    SELECT 1 FROM public.crm_residencias_usuario_roles ur
    JOIN public.crm_residencias_permisos pm ON pm.rol_profesional_id = ur.rol_profesional_id AND pm.perfil_id = ur.perfil_id
    JOIN public.crm_residencias_pestanas pt ON pt.id = pm.pestana_id AND pt.perfil_id = pm.perfil_id
    JOIN public.crm_residencias_perfiles pf ON pf.id = ur.perfil_id AND pf.activo = true
    WHERE ur.usuario_id = auth.uid() AND ur.activo = true AND pt.clave = p_pestana
      AND ((p_accion = 'view' AND pm.puede_ver) OR (p_accion = 'create' AND pm.puede_crear) OR (p_accion = 'edit' AND pm.puede_editar) OR (p_accion = 'delete' AND pm.puede_borrar))
  );
$$;
CREATE OR REPLACE FUNCTION public.crm_residencias_puede_acceder_residente(p_residente_id uuid, p_pestana text, p_accion text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS $$
  SELECT public.crm_residencias_tiene_permiso(p_pestana, p_accion);
$$;
REVOKE EXECUTE ON FUNCTION public.crm_residencias_es_admin_o_rrhh() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.crm_residencias_tiene_permiso(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.crm_residencias_puede_acceder_residente(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_residencias_es_admin_o_rrhh() TO authenticated;
GRANT EXECUTE ON FUNCTION public.crm_residencias_tiene_permiso(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.crm_residencias_puede_acceder_residente(uuid, text, text) TO authenticated;

INSERT INTO public.crm_residencias_perfiles (codigo, nombre, descripcion) VALUES ('crm-residencias','CRM-Residencias','Gestión independiente de expedientes, cuidados y seguimiento residencial') ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion;
INSERT INTO public.crm_residencias_pestanas (perfil_id, clave, nombre, seccion, orden)
SELECT p.id, v.clave, v.nombre, v.seccion, v.orden FROM public.crm_residencias_perfiles p CROSS JOIN (VALUES
('residentes','Residentes','general',10),('contactos','Contactos y familiares','general',20),('evolucion_temporal','Evolución temporal','general',30),('productos','Productos','general',40),('datos_adicionales','Datos adicionales','general',50),('enseres','Enseres','general',60),('informes','Informes','general',70),('documentos','Documentos','general',80),('observaciones','Observaciones','general',90),('antecedentes','Patologías, alergias y antecedentes','medico',110),('tratamientos','Tratamientos','medico',120),('informe_medico','Informe médico','medico',130),('escalas_medicas','Escalas médicas','medico',140),('seguimiento_medico','Seguimiento médico','medico',150),('datos_medicos','Datos médicos','medico',160),('sujeciones','Sujeciones','medico',170),('valoraciones_medicas','Valoraciones médicas','medico',180),('pruebas_diagnosticas','Analíticas y pruebas diagnósticas','medico',190),('estancias_unidades','Estancias en unidades','medico',200),('actividades_enfermeria','Actividades de enfermería','enfermeria',210),('controles','Controles','enfermeria',220),('escalas_enfermeria','Escalas de enfermería','enfermeria',230),('seguimiento_enfermeria','Seguimiento de enfermería','enfermeria',240),('valoracion_cuidados','Valoración de cuidados','enfermeria',250),('valoraciones_enfermeria','Valoraciones de enfermería','enfermeria',260),('informes_enfermeria','Informes de enfermería','enfermeria',270),('trabajo_social','Trabajador social','profesionales',310),('psicologia','Psicología','profesionales',320),('animacion_sociocultural','Animación sociocultural','profesionales',330),('fisioterapia','Fisioterapia','profesionales',340),('dietetica','Dietética','profesionales',350),('terapia_ocupacional','Terapia ocupacional','profesionales',360),('supervision','Supervisión','profesionales',370),('auxiliar','Auxiliar y gerocultor','profesionales',380),('direccion','Dirección','profesionales',390),('atencion_espiritual','Atención espiritual','profesionales',400),('pedagogia','Pedagogía','profesionales',410),('podologia','Podología','profesionales',420),('educacion','Educación','profesionales',430),('logopedia','Logopedia','profesionales',440),('psiquiatria','Psiquiatría','profesionales',450),('administracion','Administración','profesionales',460),('recepcion','Recepción','profesionales',470),('reuniones','Reuniones interdisciplinares','interdisciplinar',510),('valoraciones_unificadas','Valoraciones unificadas','interdisciplinar',520),('plan_atencion','Plan de atención','interdisciplinar',530),('comunicaciones','Comunicaciones','interdisciplinar',540),('revision_sujeciones','Revisión de sujeciones','interdisciplinar',550),('incidencias','Incidencias','interdisciplinar',560)
) AS v(clave,nombre,seccion,orden) WHERE p.codigo='crm-residencias' ON CONFLICT (perfil_id,clave) DO UPDATE SET nombre=EXCLUDED.nombre,seccion=EXCLUDED.seccion,orden=EXCLUDED.orden;
INSERT INTO public.crm_residencias_roles_profesionales (perfil_id,codigo,nombre,descripcion)
SELECT p.id,v.codigo,v.nombre,v.descripcion FROM public.crm_residencias_perfiles p CROSS JOIN (VALUES
('medico','Médico','Acceso clínico y prescripción'),('enfermeria','Enfermería','Cuidados, controles y seguimiento de enfermería'),('gerocultor','Gerocultor','Cuidados diarios y observaciones asistenciales'),('psicologo','Psicólogo','Valoraciones y seguimiento psicológico'),('trabajador_social','Trabajador social','Área social, contactos y recursos'),('animador_sociocultural','Animador sociocultural','Actividades y participación'),('fisioterapeuta','Fisioterapeuta','Movilidad y rehabilitación'),('dietista','Dietista','Alimentación y dietas'),('terapeuta_ocupacional','Terapeuta ocupacional','Autonomía y terapia ocupacional'),('supervisor','Supervisor','Supervisión asistencial'),('auxiliar','Auxiliar','Apoyo asistencial'),('director','Director','Dirección del centro'),('atencion_espiritual','Atención espiritual','Acompañamiento espiritual'),('pedagogo','Pedagogo','Intervención pedagógica'),('podologo','Podólogo','Seguimiento podológico'),('educador','Educador','Intervención educativa'),('logopeda','Logopeda','Comunicación y deglución'),('psiquiatra','Psiquiatra','Seguimiento psiquiátrico'),('administracion','Administración','Gestión administrativa'),('recepcion','Recepción','Recepción y comunicaciones')
) AS v(codigo,nombre,descripcion) WHERE p.codigo='crm-residencias' ON CONFLICT (perfil_id,codigo) DO UPDATE SET nombre=EXCLUDED.nombre,descripcion=EXCLUDED.descripcion;
WITH base AS (SELECT p.id perfil_id,r.id rol_id,t.id pestana_id FROM public.crm_residencias_perfiles p JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id=p.id JOIN public.crm_residencias_pestanas t ON t.perfil_id=p.id WHERE p.codigo='crm-residencias' AND t.clave IN ('residentes','contactos','datos_adicionales','enseres','documentos','observaciones','reuniones','valoraciones_unificadas','plan_atencion','comunicaciones','incidencias'))
INSERT INTO public.crm_residencias_permisos(perfil_id,rol_profesional_id,pestana_id,puede_ver,puede_crear,puede_editar) SELECT perfil_id,rol_id,pestana_id,true,true,true FROM base ON CONFLICT(rol_profesional_id,pestana_id) DO UPDATE SET puede_ver=true,puede_crear=true,puede_editar=true;
WITH reglas(codigo,clave) AS (VALUES
('medico','antecedentes'),('medico','tratamientos'),('medico','informe_medico'),('medico','escalas_medicas'),('medico','seguimiento_medico'),('medico','datos_medicos'),('medico','sujeciones'),('medico','valoraciones_medicas'),('medico','pruebas_diagnosticas'),('medico','estancias_unidades'),('enfermeria','actividades_enfermeria'),('enfermeria','controles'),('enfermeria','escalas_enfermeria'),('enfermeria','seguimiento_enfermeria'),('enfermeria','valoracion_cuidados'),('enfermeria','valoraciones_enfermeria'),('enfermeria','informes_enfermeria'),('gerocultor','actividades_enfermeria'),('gerocultor','controles'),('gerocultor','seguimiento_enfermeria'),('gerocultor','valoracion_cuidados'),('psicologo','psicologia'),('psicologo','valoraciones_unificadas'),('trabajador_social','trabajo_social'),('trabajador_social','contactos'),('animador_sociocultural','animacion_sociocultural'),('fisioterapeuta','fisioterapia'),('dietista','dietetica'),('terapeuta_ocupacional','terapia_ocupacional'),('supervisor','supervision'),('supervisor','auxiliar'),('auxiliar','auxiliar'),('director','direccion'),('atencion_espiritual','atencion_espiritual'),('pedagogo','pedagogia'),('podologo','podologia'),('educador','educacion'),('logopeda','logopedia'),('psiquiatra','psiquiatria'),('administracion','administracion'),('recepcion','recepcion'))
INSERT INTO public.crm_residencias_permisos(perfil_id,rol_profesional_id,pestana_id,puede_ver,puede_crear,puede_editar) SELECT p.id,r.id,t.id,true,true,true FROM reglas x JOIN public.crm_residencias_perfiles p ON p.codigo='crm-residencias' JOIN public.crm_residencias_roles_profesionales r ON r.perfil_id=p.id AND r.codigo=x.codigo JOIN public.crm_residencias_pestanas t ON t.perfil_id=p.id AND t.clave=x.clave ON CONFLICT(rol_profesional_id,pestana_id) DO UPDATE SET puede_ver=true,puede_crear=true,puede_editar=true;

CREATE INDEX IF NOT EXISTS crm_residencias_usuario_roles_usuario_idx ON public.crm_residencias_usuario_roles(usuario_id,activo);
CREATE INDEX IF NOT EXISTS crm_residencias_permisos_rol_pestana_idx ON public.crm_residencias_permisos(rol_profesional_id,pestana_id);
ALTER TABLE public.crm_residencias_perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_pestanas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_roles_profesionales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_permisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_usuario_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_residentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_contactos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_direcciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_estancias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_datos_adicionales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_enseres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_observaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_informes_medicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_tratamientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_tratamiento_horarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_sujeciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_valoraciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_seguimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_controles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_cuidados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_reuniones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_reunion_participantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_actividades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_residencias_incidencias ENABLE ROW LEVEL SECURITY;

GRANT SELECT,INSERT,UPDATE,DELETE ON public.crm_residencias_perfiles,public.crm_residencias_pestanas,public.crm_residencias_roles_profesionales,public.crm_residencias_permisos,public.crm_residencias_usuario_roles,public.crm_residencias_residentes,public.crm_residencias_contactos,public.crm_residencias_direcciones,public.crm_residencias_estancias,public.crm_residencias_datos_adicionales,public.crm_residencias_enseres,public.crm_residencias_documentos,public.crm_residencias_observaciones,public.crm_residencias_informes_medicos,public.crm_residencias_tratamientos,public.crm_residencias_tratamiento_horarios,public.crm_residencias_sujeciones,public.crm_residencias_valoraciones,public.crm_residencias_seguimientos,public.crm_residencias_controles,public.crm_residencias_cuidados,public.crm_residencias_reuniones,public.crm_residencias_reunion_participantes,public.crm_residencias_actividades,public.crm_residencias_incidencias TO authenticated;

DROP POLICY IF EXISTS "crm_residencias_perfiles_select" ON public.crm_residencias_perfiles;
CREATE POLICY "crm_residencias_perfiles_select" ON public.crm_residencias_perfiles FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "crm_residencias_perfiles_insert" ON public.crm_residencias_perfiles;
CREATE POLICY "crm_residencias_perfiles_insert" ON public.crm_residencias_perfiles FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_perfiles_update" ON public.crm_residencias_perfiles;
CREATE POLICY "crm_residencias_perfiles_update" ON public.crm_residencias_perfiles FOR UPDATE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh()) WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_perfiles_delete" ON public.crm_residencias_perfiles;
CREATE POLICY "crm_residencias_perfiles_delete" ON public.crm_residencias_perfiles FOR DELETE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_pestanas_select" ON public.crm_residencias_pestanas;
CREATE POLICY "crm_residencias_pestanas_select" ON public.crm_residencias_pestanas FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "crm_residencias_pestanas_insert" ON public.crm_residencias_pestanas;
CREATE POLICY "crm_residencias_pestanas_insert" ON public.crm_residencias_pestanas FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_pestanas_update" ON public.crm_residencias_pestanas;
CREATE POLICY "crm_residencias_pestanas_update" ON public.crm_residencias_pestanas FOR UPDATE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh()) WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_pestanas_delete" ON public.crm_residencias_pestanas;
CREATE POLICY "crm_residencias_pestanas_delete" ON public.crm_residencias_pestanas FOR DELETE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_roles_select" ON public.crm_residencias_roles_profesionales;
CREATE POLICY "crm_residencias_roles_select" ON public.crm_residencias_roles_profesionales FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "crm_residencias_roles_insert" ON public.crm_residencias_roles_profesionales;
CREATE POLICY "crm_residencias_roles_insert" ON public.crm_residencias_roles_profesionales FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_roles_update" ON public.crm_residencias_roles_profesionales;
CREATE POLICY "crm_residencias_roles_update" ON public.crm_residencias_roles_profesionales FOR UPDATE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh()) WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_roles_delete" ON public.crm_residencias_roles_profesionales;
CREATE POLICY "crm_residencias_roles_delete" ON public.crm_residencias_roles_profesionales FOR DELETE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_permisos_select" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_select" ON public.crm_residencias_permisos FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "crm_residencias_permisos_insert" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_insert" ON public.crm_residencias_permisos FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_permisos_update" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_update" ON public.crm_residencias_permisos FOR UPDATE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh()) WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_permisos_delete" ON public.crm_residencias_permisos;
CREATE POLICY "crm_residencias_permisos_delete" ON public.crm_residencias_permisos FOR DELETE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_usuario_roles_select" ON public.crm_residencias_usuario_roles;
CREATE POLICY "crm_residencias_usuario_roles_select" ON public.crm_residencias_usuario_roles FOR SELECT TO authenticated USING (usuario_id = auth.uid() OR public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_usuario_roles_insert" ON public.crm_residencias_usuario_roles;
CREATE POLICY "crm_residencias_usuario_roles_insert" ON public.crm_residencias_usuario_roles FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_usuario_roles_update" ON public.crm_residencias_usuario_roles;
CREATE POLICY "crm_residencias_usuario_roles_update" ON public.crm_residencias_usuario_roles FOR UPDATE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh()) WITH CHECK (public.crm_residencias_es_admin_o_rrhh());
DROP POLICY IF EXISTS "crm_residencias_usuario_roles_delete" ON public.crm_residencias_usuario_roles;
CREATE POLICY "crm_residencias_usuario_roles_delete" ON public.crm_residencias_usuario_roles FOR DELETE TO authenticated USING (public.crm_residencias_es_admin_o_rrhh());

DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('crm_residencias_residentes','residentes','id'),('crm_residencias_contactos','contactos','residente_id'),('crm_residencias_direcciones','contactos','residente_id'),('crm_residencias_estancias','evolucion_temporal','residente_id'),('crm_residencias_datos_adicionales','datos_adicionales','residente_id'),('crm_residencias_enseres','enseres','residente_id'),('crm_residencias_documentos','documentos','residente_id'),('crm_residencias_observaciones','observaciones','residente_id'),('crm_residencias_informes_medicos','informe_medico','residente_id'),('crm_residencias_tratamientos','tratamientos','residente_id'),('crm_residencias_sujeciones','sujeciones','residente_id'),('crm_residencias_valoraciones','valoraciones_unificadas','residente_id'),('crm_residencias_seguimientos','seguimiento_enfermeria','residente_id'),('crm_residencias_controles','controles','residente_id'),('crm_residencias_cuidados','valoracion_cuidados','residente_id'),('crm_residencias_reuniones','reuniones','residente_id'),('crm_residencias_actividades','actividades_enfermeria','residente_id'),('crm_residencias_incidencias','incidencias','residente_id')) AS v(tabla,pestana,columna)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_select',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.crm_residencias_puede_acceder_residente(%I,%L,''view''))',item.tabla||'_select',item.tabla,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_insert',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.crm_residencias_puede_acceder_residente(%I,%L,''create''))',item.tabla||'_insert',item.tabla,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_update',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.crm_residencias_puede_acceder_residente(%I,%L,''edit'')) WITH CHECK (public.crm_residencias_puede_acceder_residente(%I,%L,''edit''))',item.tabla||'_update',item.tabla,item.columna,item.pestana,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_delete',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.crm_residencias_puede_acceder_residente(%I,%L,''delete''))',item.tabla||'_delete',item.tabla,item.columna,item.pestana);
  END LOOP;
  FOR item IN SELECT * FROM (VALUES ('crm_residencias_tratamiento_horarios','tratamientos','tratamiento_id','tratamientos'),('crm_residencias_reunion_participantes','reuniones','reunion_id','reuniones')) AS v(tabla,pestana,columna,padre)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_select',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.crm_residencias_%I parent WHERE parent.id=%I AND public.crm_residencias_puede_acceder_residente(parent.residente_id,%L,''view'')))',item.tabla||'_select',item.tabla,item.padre,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_insert',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.crm_residencias_%I parent WHERE parent.id=%I AND public.crm_residencias_puede_acceder_residente(parent.residente_id,%L,''create'')))',item.tabla||'_insert',item.tabla,item.padre,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_update',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.crm_residencias_%I parent WHERE parent.id=%I AND public.crm_residencias_puede_acceder_residente(parent.residente_id,%L,''edit''))) WITH CHECK (EXISTS (SELECT 1 FROM public.crm_residencias_%I parent WHERE parent.id=%I AND public.crm_residencias_puede_acceder_residente(parent.residente_id,%L,''edit'')))',item.tabla||'_update',item.tabla,item.padre,item.columna,item.pestana,item.padre,item.columna,item.pestana);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',item.tabla||'_delete',item.tabla);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.crm_residencias_%I parent WHERE parent.id=%I AND public.crm_residencias_puede_acceder_residente(parent.residente_id,%L,''delete'')))',item.tabla||'_delete',item.tabla,item.padre,item.columna,item.pestana);
  END LOOP;
END $$;
