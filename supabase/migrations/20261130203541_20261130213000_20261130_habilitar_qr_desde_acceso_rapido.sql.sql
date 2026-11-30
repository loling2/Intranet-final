/*
# Habilitar lector QR desde el acceso rápido

1. Motivo
   - El menú de Registro de Jornada funciona antes del inicio de sesión normal y
     llama a Supabase como `anon`.
   - La primera versión de las funciones QR solo concedía EXECUTE a `authenticated`,
     por lo que el lector mostraba el PIN pero no podía iniciar la sesión QR.

2. Cambio
   - `iniciar_sesion_qr(text)`: permite la llamada anónima necesaria para validar
     el PIN que ya se ha introducido en el acceso rápido.
   - `registrar_toma_qr(uuid, text, boolean, text)`: permite guardar cada lectura
     desde esa sesión QR.
   - `cerrar_sesion_qr(uuid)`: permite cerrar la sesión al terminar.

3. Seguridad
   - No se concede acceso directo a ninguna tabla.
   - Las tres funciones siguen siendo `SECURITY DEFINER` con `search_path` fijo.
   - La identidad se obtiene exclusivamente validando el PIN contra un perfil activo.
   - La función de registro solo acepta una sesión válida y no permite que el cliente
     indique quién realiza la toma.
   - Se mantiene revocado EXECUTE para `public`; solo `anon` y `authenticated`
     reciben las funciones estrictamente necesarias para este flujo.
*/

REVOKE EXECUTE ON FUNCTION public.iniciar_sesion_qr(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.registrar_toma_qr(uuid, text, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.cerrar_sesion_qr(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.iniciar_sesion_qr(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_toma_qr(uuid, text, boolean, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cerrar_sesion_qr(uuid) TO anon, authenticated;
