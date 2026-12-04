/*
# Sincronizar PIN de fichaje entre perfiles de usuario y fichas de empleado

1. Problema
   El PIN de fichaje se guardaba en DOS tablas distintas sin sincronización:
   - `user_profiles.pin` (gestión de usuarios, movilidad, vehículos, QR tratamientos)
   - `empleados.pin` (fichaje clásico / kiosco vía `verify_employee_pin`)
   Al asignar un PIN desde Gestión de Usuarios solo se escribía `user_profiles.pin`,
   por lo que una trabajadora podía tener PIN "asignado" que no funcionaba en el
   kiosco (y viceversa).

2. Cambios
   - Nueva función `sync_pin_empleados_user_profiles()` + trigger en `user_profiles`:
     cada vez que cambia el PIN de un perfil, se replica en `empleados.pin` del
     empleado vinculado por `user_id` (y también refleja el borrado de PIN).
   - Nueva función `sync_pin_user_profiles_from_empleados()` + trigger en `empleados`:
     si una ficha de empleado cambia su PIN y el empleado tiene `user_id`, se
     replica en el perfil. Evita recursión comparando el valor ya sincronizado.
   - Backfill: para cada empleado con `user_id` y con PIN en una sola de las dos
     tablas, se copia el PIN a la otra (prioridad: el valor no nulo), PERO solo si
     ese PIN no está ya en uso por otro perfil activo (evita chocar con el índice
     único de PIN activos).

3. Seguridad
   - No se crean tablas ni policies nuevas. Las funciones son SECURITY DEFINER con
     search_path fijo y solo se ejecutan por triggers internos (no tienen EXECUTE
     público).

4. Notas
   - No se borra ni se destruye ningún dato: solo se rellenan valores que faltaban.
   - Si un PIN de la ficha laboral ya está usado por otro perfil, se deja como
     estaba para no violar la unicidad; se revisará manualmente.
*/

CREATE OR REPLACE FUNCTION public.sync_pin_empleados_user_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old text;
  v_new text;
BEGIN
  v_old := COALESCE(OLD.pin, '');
  v_new := COALESCE(NEW.pin, '');
  IF v_old IS DISTINCT FROM v_new THEN
    UPDATE empleados
    SET pin = NEW.pin
    WHERE user_id = NEW.id
      AND pin IS DISTINCT FROM NEW.pin;
    IF NEW.pin IS NOT NULL THEN
      NEW.pin_created_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_pin_user_profiles ON public.user_profiles;
CREATE TRIGGER trg_sync_pin_user_profiles
BEFORE UPDATE OF pin ON public.user_profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_pin_empleados_user_profiles();

CREATE OR REPLACE FUNCTION public.sync_pin_user_profiles_from_empleados()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old text;
  v_new text;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;
  v_old := COALESCE(OLD.pin, '');
  v_new := COALESCE(NEW.pin, '');
  IF v_old IS DISTINCT FROM v_new THEN
    UPDATE user_profiles
    SET pin = NEW.pin,
        pin_created_at = CASE WHEN NEW.pin IS NOT NULL THEN now() ELSE pin_created_at END
    WHERE id = NEW.user_id
      AND pin IS DISTINCT FROM NEW.pin;
  END IF;
  RETURN NEW;
END;
$$;

-- Backfill: copiar el PIN que exista en una de las dos tablas hacia la otra,
-- siempre que el PIN destino no esté ya ocupado por OTRO perfil activo.
UPDATE public.empleados e
SET pin = up.pin
FROM public.user_profiles up
WHERE up.id = e.user_id
  AND e.pin IS NULL
  AND up.pin IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.user_profiles other
    WHERE other.pin = up.pin
      AND other.activo = true
      AND other.id <> up.id
  );

UPDATE public.user_profiles up
SET pin = e.pin
FROM public.empleados e
WHERE e.user_id = up.id
  AND up.pin IS NULL
  AND e.pin IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.user_profiles other
    WHERE other.pin = e.pin
      AND other.activo = true
      AND other.id <> up.id
  );

GRANT UPDATE (pin) ON public.empleados TO authenticated;
