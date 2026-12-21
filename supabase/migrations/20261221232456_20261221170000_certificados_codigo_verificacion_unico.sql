-- Codigo CSV unico e inmutable por certificado, derivado del propio id del certificado.
-- Asi cada certificado emitido queda registrado con un codigo distinto para verificacion.
ALTER TABLE public.certificados_examenes
  ADD COLUMN IF NOT EXISTS codigo_verificacion text
  GENERATED ALWAYS AS ('CSV-' || upper(substr(regexp_replace(id::text, '-', '', 'g'), 1, 26))) STORED;

CREATE UNIQUE INDEX IF NOT EXISTS certificados_examenes_codigo_unico
  ON public.certificados_examenes (codigo_verificacion);