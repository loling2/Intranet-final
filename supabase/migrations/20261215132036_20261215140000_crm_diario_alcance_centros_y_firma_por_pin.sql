/*
# CRM: alcance estricto por centros y firma de asignaciones por PIN de cualquier empleado

## Propósito
1. Los supervisores y coordinadores solo ven información de su centro o sus centros
   asignados (hasta ahora la función `crm_es_gestor()` les daba alcance global).
2. En el Diario, "Añadir asignación" debe aceptar el PIN de cualquier empleado activo:
   la firma queda a nombre de la persona dueña de ese PIN, no del usuario conectado.

## 1. Función `crm_firmar_nota_diario(uuid, text)` (recreada)
- Antes comparaba el PIN con el del usuario de sesión: solo funcionaba con el PIN
  propio. Ahora identifica a la persona mediante `validate_vehicle_pin` (cualquier
  PIN activo) y firma con su id y su nombre.
- La anotación debe ser visible para quien añade la asignación: admin/RRHH (global)
  o nota de sus centros asignados o sin centro.
- Se mantienen los códigos AUTOR_ORIGINAL (el dueño del PIN es quien creó la nota)
  y DUPLICADO (ya firmó esa persona), y PIN_INVALID si el PIN no pertenece a nadie
  activo.

## 2. Función `crm_crear_nota_diario_generico(date, text, text, uuid)` (recreada)
- Igual que la versión vigente, pero el check del centro pasa de `crm_es_gestor()`
  a `is_admin_or_rrhh()`: solo admin y RRHH pueden elegir un centro fuera de los
  suyos; supervisor y coordinador solo pueden crear notas en sus centros.

## 3. Políticas del Diario (recreadas)
- `crm_diario_general_notas_select_por_centros` y `crm_diario_nota_firmas_select_por_centros`:
  se sustituye `crm_es_gestor()` por `is_admin_or_rrhh()`. Admin y RRHH ven todo;
  supervisor y coordinador ven solo las notas de sus centros y las notas sin centro.

## 4. Función `crm_puede_ver_residente(uuid)` (recreada, endurecida)
- Para supervisor y coordinador se elimina la rama de asignación directa que saltaba
  el límite de centros: solo pueden ver residentes de sus centros asignados
  (`usuarios_servicios_centros` unido con `crm_usuario_centros`).
- El resto de empleados conserva la asignación directa; admin y RRHH siguen viendo todo.
- Esta función es el punto de control compartido por residentes, incidencias y demás
  datos de residentes, por lo que el ajuste alcanza a todos esos módulos.

## 5. Seguridad
- Todas las funciones son SECURITY DEFINER con search_path fijado.
- Se mantiene REVOKE de PUBLIC/anon y GRANT a authenticated en las RPC.
- No se modifica ni elimina ningún dato.
*/

CREATE OR REPLACE FUNCTION public.crm_firmar_nota_diario(
  p_nota_id uuid,
  p_pin text
)
RETURNS TABLE (success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid;
  v_firmante_id uuid;
  v_firmante_nombre text;
  v_nota_autor_id uuid;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED'::text;
    RETURN;
  END IF;

  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RETURN QUERY SELECT false, 'PIN_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_nota_id IS NULL THEN
    RETURN QUERY SELECT false, 'NOTA_INVALID'::text;
    RETURN;
  END IF;

  -- La anotación debe ser visible para quien añade la asignación
  SELECT n.autor_id INTO v_nota_autor_id
  FROM public.crm_diario_general_notas n
  WHERE n.id = p_nota_id
    AND (
      public.is_admin_or_rrhh()
      OR n.centro_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.crm_usuario_centros uc
        WHERE uc.user_id = v_user AND uc.centro_id = n.centro_id
      )
    );

  IF v_nota_autor_id IS NULL THEN
    RETURN QUERY SELECT false, 'NOTA_INVALID'::text;
    RETURN;
  END IF;

  -- El firmante es la persona dueña del PIN introducido (cuenta activa)
  SELECT v.id, COALESCE(NULLIF(btrim(v.nombre), ''), '')
  INTO v_firmante_id, v_firmante_nombre
  FROM public.validate_vehicle_pin(p_pin) v;

  IF v_firmante_id IS NULL THEN
    RETURN QUERY SELECT false, 'PIN_INVALID'::text;
    RETURN;
  END IF;

  IF v_nota_autor_id = v_firmante_id THEN
    RETURN QUERY SELECT false, 'AUTOR_ORIGINAL'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.crm_diario_general_nota_firmas f
    WHERE f.nota_id = p_nota_id AND f.autor_id = v_firmante_id
  ) THEN
    RETURN QUERY SELECT false, 'DUPLICADO'::text;
    RETURN;
  END IF;

  INSERT INTO public.crm_diario_general_nota_firmas (nota_id, autor_id, autor_nombre)
  VALUES (p_nota_id, v_firmante_id, v_firmante_nombre);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_firmar_nota_diario(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_firmar_nota_diario(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_crear_nota_diario_generico(
  p_fecha date,
  p_contenido text,
  p_pin text,
  p_centro_id uuid
)
RETURNS TABLE (success boolean, error_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid;
  v_pin_bd text;
  v_nombre text;
  v_puesto text;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RETURN QUERY SELECT false, 'NOT_AUTHORIZED'::text;
    RETURN;
  END IF;

  IF p_pin IS NULL OR btrim(p_pin) = '' THEN
    RETURN QUERY SELECT false, 'PIN_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_fecha IS NULL THEN
    RETURN QUERY SELECT false, 'FECHA_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_contenido IS NULL OR btrim(p_contenido) = '' THEN
    RETURN QUERY SELECT false, 'CONTENIDO_REQUIRED'::text;
    RETURN;
  END IF;

  IF p_centro_id IS NULL THEN
    RETURN QUERY SELECT false, 'CENTRO_REQUIRED'::text;
    RETURN;
  END IF;

  IF NOT is_admin_or_rrhh()
     AND NOT EXISTS (
       SELECT 1
       FROM crm_usuario_centros uc
       WHERE uc.user_id = v_user AND uc.centro_id = p_centro_id
     ) THEN
    RETURN QUERY SELECT false, 'CENTRO_INVALID'::text;
    RETURN;
  END IF;

  SELECT NULLIF(btrim(pin), '') INTO v_pin_bd
  FROM user_profiles WHERE id = v_user;
  IF v_pin_bd IS NULL OR btrim(p_pin) <> v_pin_bd THEN
    RETURN QUERY SELECT false, 'PIN_INVALID'::text;
    RETURN;
  END IF;

  SELECT up.nombre,
         COALESCE(
           NULLIF(btrim((SELECT e.puesto FROM empleados e WHERE e.user_id = v_user LIMIT 1)), ''),
           NULLIF(btrim(up.profesion), ''), ''
         )
  INTO v_nombre, v_puesto
  FROM user_profiles up
  WHERE up.id = v_user;

  INSERT INTO crm_diario_general_notas (fecha, puesto, contenido, autor_id, autor_nombre, centro_id)
  VALUES (p_fecha, v_puesto, btrim(p_contenido), v_user, COALESCE(v_nombre, ''), p_centro_id);

  RETURN QUERY SELECT true, NULL::text;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_crear_nota_diario_generico(date, text, text, uuid) TO authenticated;

DROP POLICY IF EXISTS "crm_diario_general_notas_select_por_centros" ON public.crm_diario_general_notas;
CREATE POLICY "crm_diario_general_notas_select_por_centros" ON public.crm_diario_general_notas
FOR SELECT
TO authenticated
USING (
  is_admin_or_rrhh()
  OR centro_id IS NULL
  OR EXISTS (
    SELECT 1 FROM crm_usuario_centros uc
    WHERE uc.user_id = auth.uid() AND uc.centro_id = crm_diario_general_notas.centro_id
  )
);

DROP POLICY IF EXISTS "crm_diario_nota_firmas_select_por_centros" ON public.crm_diario_general_nota_firmas;
CREATE POLICY "crm_diario_nota_firmas_select_por_centros" ON public.crm_diario_general_nota_firmas
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM crm_diario_general_notas n
    WHERE n.id = crm_diario_general_nota_firmas.nota_id
      AND (
        is_admin_or_rrhh()
        OR n.centro_id IS NULL
        OR EXISTS (
          SELECT 1 FROM crm_usuario_centros uc
          WHERE uc.user_id = auth.uid() AND uc.centro_id = n.centro_id
        )
      )
  )
);

CREATE OR REPLACE FUNCTION public.crm_puede_ver_residente(p_usuario_servicio_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $function$
SELECT
is_admin_or_rrhh()
OR (
  NOT EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND (
        up.role IN ('supervisor', 'coordinador')
        OR up.roles && ARRAY['supervisor', 'coordinador']::text[]
      )
  )
  AND EXISTS (
    SELECT 1 FROM public.crm_paciente_asignaciones a
    WHERE a.usuario_servicio_id = p_usuario_servicio_id
    AND a.user_id = auth.uid()
  )
)
OR EXISTS (
  SELECT 1
  FROM public.usuarios_servicios_centros uc
  JOIN public.crm_usuario_centros ucc ON ucc.centro_id = uc.centro_id
  WHERE uc.usuario_servicio_id = p_usuario_servicio_id
  AND ucc.user_id = auth.uid()
);
$function$;
