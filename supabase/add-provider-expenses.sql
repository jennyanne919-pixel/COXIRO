-- Fase 61: gastos propios de cada profesional para su apartado "Contabilidad".
-- Aditivo y repetible. Ejecutar ANTES de subir el código.
-- Solo el servidor lee y escribe aquí (RLS activada y sin políticas): cada
-- consulta filtra por el profesional de la sesión.
create table if not exists public.provider_expenses (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers(user_id) on delete cascade,
  fecha date not null,
  concepto text not null,
  categoria text not null,
  base numeric(12,2) not null check (base >= 0),
  cuota numeric(12,2) not null default 0 check (cuota >= 0),
  total numeric(12,2) generated always as (base + cuota) stored,
  deducible boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists provider_expenses_prov_fecha_idx on public.provider_expenses (provider_id, fecha);

alter table public.provider_expenses enable row level security;
revoke all on public.provider_expenses from anon, authenticated;
