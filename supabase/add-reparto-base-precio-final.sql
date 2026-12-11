-- Fase 65b: la comisión de la closer puede calcularse sobre el precio final
-- que paga el cliente. Aditivo y repetible. Ejecutar ANTES de subir el código.
alter table public.reparto_servicio drop constraint if exists reparto_servicio_base_check;
alter table public.reparto_servicio
  add constraint reparto_servicio_base_check
  check (base in ('neto_proveedor','base_imponible','precio_final'));
