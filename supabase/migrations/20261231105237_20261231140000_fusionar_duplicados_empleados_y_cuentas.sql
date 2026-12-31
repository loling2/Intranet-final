/*
# Fusionar duplicados de empleados y de cuentas de acceso

1. Contexto
   - Al permitirse DNI en blanco al crear empleados, se crearon filas duplicadas
     en `empleados` (misma persona dos veces) y cuentas duplicadas en
     `user_profiles` (con correo mal escrito o sin PIN). Esto hacia que una
     misma persona apareciera mas veces en "Gestion de Usuarios" que en
     "Empleados".

2. Cambios de datos (sin perdida de informacion)
   - Se reasignan a la fila BUENA de cada persona todos los datos colgados de la
     fila duplicada: fichajes, correcciones de fichajes, historial de centros,
     bajas Vitaly, historial de contrato y descargas PRL.
   - Se re-enlaza cada empleado bueno a su cuenta de acceso buena (la activa y
     con PIN).
   - Se eliminan SOLO las filas duplicadas sin datos (8 de empleados y 4 de
     user_profiles), verificadas antes una a una.
   - Orden importante: primero se eliminan los duplicados y despues se
     re-enlazan las cuentas, porque existen triggers de sincronizacion de DNI
     entre ambas tablas que chocarian con las filas duplicadas aun presentes.

3. Prevencion
   - Indice unico (case-insensitive, sin espacios) en user_profiles.email y en
     empleados.email: impide volver a crear dos cuentas o dos fichas con el
     mismo correo. Omiten filas sin correo.

4. Seguridad
   - No se crean tablas nuevas ni cambian permisos/RLS.
*/

-- 1) Reasignar datos colgados de duplicados a la fila buena
WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),  -- GO → Mirella
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),  -- Maria Adela
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),  -- Kilian
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),  -- Maria Ramos
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),  -- Maria Angelica
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),  -- Vlada
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),  -- Vlada
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)   -- Jose Daniel
)
UPDATE fichajes f SET empleado_id = m.keep_id FROM m WHERE f.empleado_id = m.dup_id;

WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)
)
UPDATE fichajes_correcciones fc SET empleado_id = m.keep_id FROM m WHERE fc.empleado_id = m.dup_id;

WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)
)
UPDATE employee_centro_history h SET empleado_id = m.keep_id FROM m WHERE h.empleado_id = m.dup_id;

WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)
)
UPDATE bajas_vitaly bv SET empleado_id = m.keep_id FROM m WHERE bv.empleado_id = m.dup_id;

WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)
)
UPDATE historial_contrato hc SET empleado_id = m.keep_id FROM m WHERE hc.empleado_id = m.dup_id;

WITH m(dup_id, keep_id) AS (
  VALUES
    ('5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid, '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid),
    ('297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid, '8d0aba33-130f-4bcb-a8de-c5a3deb6f504'::uuid),
    ('5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid, '15762139-3295-4ce1-be27-e693e29526f9'::uuid),
    ('be57c18a-601c-4125-b707-457248ea23c6'::uuid, '59c3e714-01c9-4e0a-b9dd-2fae3846b48f'::uuid),
    ('e7334229-e305-4606-b29c-7bb61faf59f7'::uuid, 'f8270dee-0414-4040-83a0-3ec1f3c63fd2'::uuid),
    ('cbedb301-c45f-4685-bf67-f22a41a58790'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid, '8d230bfe-81d7-45c3-89cb-280261b33765'::uuid),
    ('60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid, 'fee30aaa-a176-49fb-a909-57bebcbbc332'::uuid)
)
UPDATE prl_download_logs pl SET empleado_id = m.keep_id FROM m WHERE pl.empleado_id = m.dup_id;

-- 2) Eliminar duplicados de empleados (sin datos, ya reasignados)
DELETE FROM empleados WHERE id IN (
  '5ad00a21-e28e-48fd-aae5-ba069b068259'::uuid,
  '297fdb48-e67e-4f0c-ac57-2393a0de97c5'::uuid,
  '5a9302cd-3520-4872-a6b9-6fd732dea077'::uuid,
  'be57c18a-601c-4125-b707-457248ea23c6'::uuid,
  'e7334229-e305-4606-b29c-7bb61faf59f7'::uuid,
  'cbedb301-c45f-4685-bf67-f22a41a58790'::uuid,
  '9753ed62-1b30-4131-aa43-31d807f8fc84'::uuid,
  '60ced1c0-22fc-4842-b477-e92b9d2bfd70'::uuid
);

-- 3) Eliminar cuentas de acceso duplicadas (sin datos asociados, verificado)
DELETE FROM user_profiles WHERE id IN (
  '0f81d260-9df0-4a0c-8181-9830990daa68'::uuid,  -- irellaglez13@gmail.com (mal escrito)
  '85c6b960-639d-43ab-9736-4db9d9365c06'::uuid,  -- Kilian duplicada, inactiva
  '46214e60-82df-40d1-99d1-d9c95dd4a971'::uuid,  -- Vlada duplicada, inactiva
  'c42480b0-16f7-4f6e-ac25-f38e83accdec'::uuid   -- Luis Garcia duplicada, inactiva
);

-- 4) Enlazar cada empleado bueno a su cuenta de acceso buena (ya sin duplicados)
UPDATE empleados SET user_id = '306ac13f-7704-4ecb-ae07-b88e678a45df'::uuid
  WHERE id = '6db66ad3-3da1-4266-9edf-608f8cc02463'::uuid;  -- Mirella
UPDATE empleados SET user_id = '9ae7f4c8-94ec-4562-93eb-b5644a7b9d0c'::uuid
  WHERE id = '15762139-3295-4ce1-be27-e693e29526f9'::uuid;  -- Kilian

-- 5) Prevencion: un correo = una cuenta / una ficha
CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_email_normalizado_key
  ON user_profiles (lower(btrim(email)))
  WHERE nullif(btrim(email), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS empleados_email_normalizado_key
  ON empleados (lower(btrim(email)))
  WHERE nullif(btrim(email), '') IS NOT NULL;
