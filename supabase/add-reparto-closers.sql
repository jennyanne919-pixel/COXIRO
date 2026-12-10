-- Fase 65: beneficiarios (closers, socios...), reparto por servicio y registro
-- de comisiones por venta. Aditivo y repetible. Ejecutar ANTES de subir el código.
-- Solo el servidor (service role) lee y escribe aquí: RLS activada y sin políticas.

create table if not exists public.beneficiarios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  rol text not null default 'closer' check (rol in ('closer','socio','otro')),
  tipo text not null default 'autonomo' check (tipo in ('sociedad','autonomo','no_residente')),
  nif text,
  pais text,
  direccion text,
  email text,
  retencion_irpf numeric(5,2) not null default 0 check (retencion_irpf >= 0 and retencion_irpf <= 100),
  certificado_residencia_hasta date,
  mandato_firmado_en date,
  stripe_account_id text,
  codigo text unique check (codigo is null or codigo ~ '^[a-z0-9-]{3,30}$'),
  activo boolean not null default true,
  notas text,
  created_at timestamptz not null default now()
);

-- Reparto de un servicio. "closer": % de la base elegida para la closer de la
-- venta (si la venta no tiene closer, no se genera). "fijo": % de lo que queda
-- después de la comisión de la closer; los fijos de un servicio deben sumar 100.
create table if not exists public.reparto_servicio (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  concepto text not null check (concepto in ('closer','fijo')),
  beneficiario_id uuid references public.beneficiarios(id) on delete restrict,
  porcentaje numeric(6,3) not null check (porcentaje > 0 and porcentaje <= 100),
  base text not null default 'neto_proveedor' check (base in ('neto_proveedor','base_imponible')),
  created_at timestamptz not null default now(),
  check ((concepto = 'closer' and beneficiario_id is null) or (concepto = 'fijo' and beneficiario_id is not null))
);
create unique index if not exists reparto_servicio_closer_uq on public.reparto_servicio (service_id) where concepto = 'closer';
create unique index if not exists reparto_servicio_fijo_uq on public.reparto_servicio (service_id, beneficiario_id) where concepto = 'fijo';

alter table public.transactions add column if not exists closer_id uuid references public.beneficiarios(id);

-- Lo que corresponde a cada beneficiario en cada cobro. De momento solo es un
-- registro: no mueve dinero (el proveedor recibe su importe completo).
create table if not exists public.reparto_lineas (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  beneficiario_id uuid not null references public.beneficiarios(id),
  concepto text not null check (concepto in ('closer','fijo')),
  porcentaje numeric(6,3) not null,
  base_importe numeric(12,2) not null,
  importe numeric(12,2) not null check (importe >= 0),
  estado text not null default 'pendiente' check (estado in ('pendiente','liberada','pagada','anulada')),
  liberar_desde date not null,
  created_at timestamptz not null default now(),
  unique (transaction_id, concepto, beneficiario_id)
);
create index if not exists reparto_lineas_benef_idx on public.reparto_lineas (beneficiario_id, estado);

alter table public.beneficiarios enable row level security;
alter table public.reparto_servicio enable row level security;
alter table public.reparto_lineas enable row level security;
revoke all on public.beneficiarios from anon, authenticated;
revoke all on public.reparto_servicio from anon, authenticated;
revoke all on public.reparto_lineas from anon, authenticated;
