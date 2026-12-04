/*
# PIN de fichaje únicos en todas las tablas y sin colisiones al generar

1. Objetivo
   - Un PIN no puede asignarse si ya está en uso por OTRA persona activa, aunque
     pertenezca a sociedades distintas. Vale para perfiles de usuario y fichas de
     empleado, en ambas direcciones.
   - La generación aleatoria no puede producir un PIN ya en uso.

2. Cambios
   - Función `assert_pin_disponible(p_pin, p_profile_id, p_empleado_id)`: busca el
     PIN en `user_profiles` (perfiles activos) y en `empleados` (empleados activos),
     excluyendo siempre la propia persona que lo va a usar (su perfil y su ficha).
     Si está ocupado, cancela la escritura con aviso en español. SECURITY DEFINER
     con search_path fijo; se revoca EXECUTE al público (solo la llaman triggers).
   - Funciones envoltorio `validate_pin_user_profiles()` y `validate_pin_empleados()`
     para usar como triggers: toman los valores de la fila (NEW) y llaman a la
     validación.
   - Triggers en `user_profiles` (INSERT y UPDATE del pin) y en `empleados` (INSERT
     y UPDATE del pin) que validan el PIN antes de guardarlo.
   - Los PIN existentes no se modifican: todos pueden seguir fichando igual. Dos
     parejas de empleados comparten PIN de antes (1234 y 5678); el límite aplica a
     partir de ahora, de modo que esos PIN ya no se podrán repetir en nuevas
     asignaciones.

3. Seguridad
   - Sin tablas nuevas ni cambios de policies. Las funciones de validación no tienen
     EXECUTE público.
*/

CREATE OR REPLACE FUNCTION public.assert_pin_disponible(
  p_pin text,
  p_profile_id uuid,
  p_empleado_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_pin IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM user_profiles
    WHERE pin = p_pin AND activo = true AND id IS DISTINCT FROM p_profile_id
  ) OR EXISTS (
    SELECT 1 FROM empleados
    WHERE pin = p_pin AND activo = true AND id IS DISTINCT FROM p_empleado_id
  ) THEN
    RAISE EXCEPTION 'PIN no disponible: ya está en uso por otra persona activa. Utiliza uno diferente.';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assert_pin_disponible(text, uuid, uuid) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.validate_pin_user_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_pin_disponible(NEW.pin, NEW.id, NULL);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_pin_empleados()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_pin_disponible(NEW.pin, NULL, NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assert_pin_disponible_perfiles ON public.user_profiles;
CREATE TRIGGER trg_assert_pin_disponible_perfiles
BEFORE INSERT OR UPDATE OF pin ON public.user_profiles
FOR EACH ROW
EXECUTE FUNCTION public.validate_pin_user_profiles();

DROP TRIGGER IF EXISTS trg_assert_pin_disponible_empleados ON public.empleados;
CREATE TRIGGER trg_assert_pin_disponible_empleados
BEFORE INSERT OR UPDATE OF pin ON public.empleados
FOR EACH ROW
EXECUTE FUNCTION public.validate_pin_empleados();
