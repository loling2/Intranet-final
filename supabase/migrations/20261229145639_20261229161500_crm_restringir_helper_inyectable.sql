/*
# Restringir helper interno de autorización de inyectables

## Cambios
- El helper `crm_puede_administrar_inyectable` solo se utiliza desde las funciones servidoras que guardan tomas.
- Se revoca su ejecución directa para `authenticated`, `anon` y `PUBLIC`.

## Seguridad
- La validación sigue funcionando dentro de funciones `SECURITY DEFINER` propiedad del servidor.
- Se evita exponer a la aplicación una consulta remota independiente sobre la habilitación profesional de empleados.

## Notas
- No se modifican tratamientos, tomas ni datos de empleados.
*/

REVOKE EXECUTE ON FUNCTION public.crm_puede_administrar_inyectable(uuid) FROM PUBLIC, anon, authenticated;
