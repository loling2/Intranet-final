/*
# CRM: identificación única y edición de residentes sin tocar centros

## 1. Objetivo
- Evitar que se creen o se asignen dos residentes con la misma identificación
  (DNI, NIE o pasaporte), ignorando mayúsculas, minúsculas y espacios exteriores.
- Mantener los expedientes duplicados que ya existen para no borrar ni alterar
  datos históricos automáticamente.
- Separar la edición de datos personales de la asignación de centros.

## 2. Cambios de datos
- Se utiliza la columna existente `usuarios_servicios.identificacion`.
- Los valores vacíos se guardan como NULL cuando se escriben desde el nuevo
  flujo de alta.
- Se añade un índice no único para acelerar la comprobación normalizada.
- No se eliminan residentes ni se cambian identificaciones históricas.

## 3. Seguridad e integridad
- El control de duplicados se ejecuta en PostgreSQL mediante un trigger BEFORE
  INSERT/UPDATE, por lo que no puede saltarse modificando el navegador.
- La comprobación usa un bloqueo transaccional por identificación para evitar
  que dos altas simultáneas creen el mismo valor.
- La función del trigger es SECURITY DEFINER, con search_path fijo y ejecución
  remota revocada.
- Se crea `create_crm_residente_v2`, que valida el gestor, la identificación y
  los centros en una sola operación atómica.
- La identificación no se modifica al guardar datos personales desde la ficha
  si el usuario no la ha cambiado.

## 4. Compatibilidad
- La función anterior de creación se conserva para no romper migraciones ni
  clientes antiguos; el panel CRM usa la nueva función v2 y siempre solicita
  la identificación.
- Los duplicados existentes se mantienen y se podrán revisar posteriormente
  de forma controlada, sin borrar expedientes.
*/

CREATE INDEX IF NOT EXISTS usuarios_servicios_identificacion_normalizada_idx
  ON public.usuarios_servicios (lower(btrim(identificacion)))
  WHERE identificacion IS NOT NULL AND btrim(identificacion) <> '';

CREATE OR REPLACE FUNCTION public.crm_validar_identificacion_residente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
DECLARE
  v_identificacion text;
  v_anterior text;
BEGIN
  v_identificacion := NULLIF(btrim(NEW.identificacion), '');
  v_anterior := NULLIF(btrim(OLD.identificacion), '');

  IF TG_OP = 'UPDATE' AND lower(COALESCE(v_identificacion, '')) = lower(COALESCE(v_anterior, '')) THEN
    IF v_identificacion IS NULL THEN
      NEW.identificacion := NULL;
    ELSE
      NEW.identificacion := upper(v_identificacion);
    END IF;
    RETURN NEW;
  END IF;

  IF v_identificacion IS NULL THEN
    NEW.identificacion := NULL;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(lower(v_identificacion), 0));

  IF EXISTS (
    SELECT 1
    FROM public.usuarios_servicios existente
    WHERE existente.id <> NEW.id
      AND NULLIF(btrim(existente.identificacion), '') IS NOT NULL
      AND lower(btrim(existente.identificacion)) = lower(v_identificacion)
  ) THEN
    RAISE EXCEPTION 'Identificación de residente duplicada'
      USING ERRCODE = '23505';
  END IF;

  NEW.identificacion := upper(v_identificacion);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_validar_identificacion_residente_trigger ON public.usuarios_servicios;
CREATE TRIGGER crm_validar_identificacion_residente_trigger
BEFORE INSERT OR UPDATE OF identificacion ON public.usuarios_servicios
FOR EACH ROW
EXECUTE FUNCTION public.crm_validar_identificacion_residente();

REVOKE EXECUTE ON FUNCTION public.crm_validar_identificacion_residente() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_crm_residente_v2(
  p_nombre text,
  p_apellidos text DEFAULT '',
  p_email text DEFAULT '',
  p_telefono text DEFAULT '',
  p_observaciones text DEFAULT '',
  p_acronimo text DEFAULT '',
  p_centro_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_identificacion text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
  v_centro uuid;
BEGIN
  IF NOT public.crm_es_gestor() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_nombre IS NULL OR length(btrim(p_nombre)) = 0 THEN
    RAISE EXCEPTION 'Nombre obligatorio';
  END IF;

  IF p_identificacion IS NULL OR length(btrim(p_identificacion)) = 0 THEN
    RAISE EXCEPTION 'Identificación obligatoria';
  END IF;

  INSERT INTO public.usuarios_servicios (
    nombre, apellidos, email, telefono, observaciones, acronimo, identificacion
  )
  VALUES (
    btrim(p_nombre),
    NULLIF(btrim(p_apellidos), ''),
    NULLIF(btrim(p_email), ''),
    NULLIF(btrim(p_telefono), ''),
    NULLIF(btrim(p_observaciones), ''),
    NULLIF(btrim(p_acronimo), ''),
    btrim(p_identificacion)
  )
  RETURNING id INTO v_id;

  IF p_centro_ids IS NOT NULL THEN
    FOREACH v_centro IN ARRAY p_centro_ids LOOP
      IF NOT public.crm_es_admin_o_rrhh()
         AND NOT EXISTS (
           SELECT 1 FROM public.crm_usuario_centros ucc
           WHERE ucc.user_id = auth.uid()
             AND ucc.centro_id = v_centro
         ) THEN
        RAISE EXCEPTION 'Centro no autorizado';
      END IF;

      INSERT INTO public.usuarios_servicios_centros (usuario_servicio_id, centro_id)
      VALUES (v_id, v_centro);
    END LOOP;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_crm_residente_v2(text, text, text, text, text, text, uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_crm_residente_v2(text, text, text, text, text, text, uuid[], text) TO authenticated;
