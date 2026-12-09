/*
# Refuerzo: retirar UPDATE de la fecha de baja al rol anon

## Resumen
Complementa la migración anterior: garantiza que también el rol `anon`
quede sin permiso de actualizar la columna `fecha_baja` de
`usuarios_servicios`, de modo que la fecha de baja solo pueda guardarse
mediante la función `crm_set_fecha_baja` (que valida el PIN).

## Cambios
- `REVOKE UPDATE (fecha_baja) ON usuarios_servicios FROM anon, authenticated;`
  (idempotente; solo afecta a esa columna).
*/

REVOKE UPDATE (fecha_baja) ON usuarios_servicios FROM anon, authenticated;
