/*
# Ajuste de la validación de PIN únicos para no bloquear cambios legítimos

1. Problema
   Al cambiar el PIN desde un perfil, el trigger de sincronización escribe el mismo
   PIN en la ficha de empleado. La validación de unicidad en `empleados` veía ese
   PIN ya presente en el propio perfil del usuario y lo confundía con una colisión,
   bloqueando el cambio.

2. Cambios
   - `validate_pin_user_profiles()`: ahora excluye también la ficha de empleado
     vinculada al perfil (por `user_id`) al comprobar si el PIN está en uso.
   - `validate_pin_empleados()`: ahora excluye también el perfil de usuario
     vinculado a la ficha (por `user_id`).

3. Seguridad
   - Sin cambios de permisos ni policies. Mismas funciones, lógica ajustada.
*/

CREATE OR REPLACE FUNCTION public.validate_pin_user_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empleado_id uuid;
BEGIN
  SELECT id INTO v_empleado_id FROM empleados WHERE user_id = NEW.id;
  PERFORM public.assert_pin_disponible(NEW.pin, NEW.id, v_empleado_id);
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
  PERFORM public.assert_pin_disponible(NEW.pin, NEW.user_id, NEW.id);
  RETURN NEW;
END;
$$;
