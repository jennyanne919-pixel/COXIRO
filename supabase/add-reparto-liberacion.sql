-- Fase 66: liberación de comisiones (retención 14 días, transferencias por Stripe
-- o pago manual) y gasto de transferencia por beneficiario.
-- Aditivo y repetible. Ejecutar ANTES de subir el código.
alter table public.beneficiarios add column if not exists via_pago text not null default 'stripe';
alter table public.beneficiarios drop constraint if exists beneficiarios_via_pago_check;
alter table public.beneficiarios add constraint beneficiarios_via_pago_check check (via_pago in ('stripe','manual'));
alter table public.beneficiarios add column if not exists gasto_transferencia_pct numeric(5,2) not null default 0;
alter table public.beneficiarios drop constraint if exists beneficiarios_gasto_pct_check;
alter table public.beneficiarios add constraint beneficiarios_gasto_pct_check check (gasto_transferencia_pct >= 0 and gasto_transferencia_pct <= 20);

alter table public.reparto_lineas add column if not exists gasto_transferencia numeric(12,2) not null default 0;
alter table public.reparto_lineas add column if not exists stripe_transfer_id text;
alter table public.reparto_lineas add column if not exists pagada_en timestamptz;
alter table public.reparto_lineas add column if not exists nota text;
