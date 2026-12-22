/*
# Crear residentes para usuarios activos con centros asignados

## Resumen
Hasta ahora solo los gestores CRM (admin, rrhh, supervisor, coordinador) podian
crear residentes. Un usuario activo podia ENTRAR al CRM (can_access_crm) y tenia
centros asignados (crm_usuario_centros), pero el alta le fallaba con "Not authorized".

## Cambio
- create_crm_residente_v2: ahora tambien autoriza a cualquier usuario activo
  (can_access_crm). Para esos usuarios NO gestores se mantiene el control por
  centro: cada centro recibido debe estar asignado en crm_usuario_centros del
  llamante, y ademas deben indicar al menos un centro (evita residentes sin centro
  creados fuera del panel).
- Los gestores siguen teniendo su permiso de siempre. No se tocan INSERT/UPDATE/
  DELETE/SELECT de las tablas: borrar y desactivar residentes sigue limitado a
  gestores.
- Idempotente: recrea la funcion con la misma firma.

## Seguridad
- SECURITY DEFINER con search_path fijo.
- EXECUTE revocado a PUBLIC/anon y concedido solo a authenticated.
*/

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
  IF NOT (public.crm_es_gestor() OR public.can_access_crm()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_nombre IS NULL OR length(btrim(p_nombre)) = 0 THEN
    RAISE EXCEPTION 'Nombre obligatorio';
  END IF;

  IF p_identificacion IS NULL OR length(btrim(p_identificacion)) = 0 THEN
    RAISE EXCEPTION 'Identificación obligatoria';
  END IF;

  IF NOT public.crm_es_gestor()
     AND (p_centro_ids IS NULL OR coalesce(array_length(p_centro_ids, 1), 0) = 0) THEN
    RAISE EXCEPTION 'Centro no autorizado';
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
