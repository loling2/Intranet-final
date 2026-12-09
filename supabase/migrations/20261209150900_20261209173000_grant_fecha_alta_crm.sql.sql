/*
# Permitir guardar la fecha de alta del residente

## 1. Objetivo
Corrige el guardado de la ficha antigua del CRM. La columna nueva
`usuarios_servicios.fecha_alta` no estaba incluida en los permisos de
actualización existentes, por lo que una edición que la contenía fallaba
completa aunque el resto de los datos fuera correcto.

## 2. Cambios
- Se concede a `authenticated` permiso UPDATE únicamente sobre `fecha_alta`.
- No se concede UPDATE directo sobre `fecha_baja`; esa columna continúa
  protegida y solo se modifica mediante `crm_set_fecha_baja`, que valida
  sesión, rol gestor y PIN activo.

## 3. Seguridad
- No se modifican tablas, datos, políticas RLS ni permisos de otras columnas.
- El permiso se limita al rol autenticado y a la columna de fecha de alta.
*/

GRANT UPDATE (fecha_alta) ON public.usuarios_servicios TO authenticated;
