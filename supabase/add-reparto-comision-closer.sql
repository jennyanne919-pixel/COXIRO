-- Fase 67: porcentaje de comisión propio de cada closer (si lo tiene, manda sobre el del servicio).
-- Aditivo y repetible. Ejecutar ANTES de subir el código.
alter table public.beneficiarios add column if not exists comision_pct numeric(6,3);
alter table public.beneficiarios drop constraint if exists beneficiarios_comision_pct_check;
alter table public.beneficiarios
  add constraint beneficiarios_comision_pct_check check (comision_pct is null or (comision_pct > 0 and comision_pct <= 100));
