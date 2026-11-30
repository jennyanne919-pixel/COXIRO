-- Fase 58: agenda de mentorías (B) y registro de uso del asistente (A).
-- Aditivo y repetible. Ejecutar ANTES de subir el código.

create extension if not exists btree_gist;

-- Ajustes de cada mentoría (servicio de tipo 'consult').
alter table public.services add column if not exists duracion_min integer not null default 60
  check (duracion_min between 15 and 480);
alter table public.services add column if not exists sesiones_incluidas integer not null default 1
  check (sesiones_incluidas between 1 and 100);
alter table public.services add column if not exists url_videollamada text;

-- Disponibilidad semanal del profesional (hora de Madrid). weekday: 1 = lunes ... 7 = domingo.
create table if not exists public.provider_availability (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers(user_id) on delete cascade,
  weekday     smallint not null check (weekday between 1 and 7),
  start_time  time not null,
  end_time    time not null,
  created_at  timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists provider_availability_idx on public.provider_availability (provider_id, weekday);

-- Días en los que no atiende (vacaciones, viajes).
create table if not exists public.provider_time_off (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers(user_id) on delete cascade,
  starts_on   date not null,
  ends_on     date not null,
  note        text,
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists provider_time_off_idx on public.provider_time_off (provider_id, starts_on);

-- Citas. Dos citas confirmadas del mismo profesional no pueden solaparse.
create table if not exists public.bookings (
  id             uuid primary key default gen_random_uuid(),
  provider_id    uuid not null references public.providers(user_id) on delete cascade,
  client_id      uuid not null references public.clients(user_id) on delete cascade,
  service_id     uuid not null references public.services(id) on delete cascade,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text not null default 'confirmada' check (status in ('confirmada','cancelada')),
  join_url       text,
  created_by     uuid,
  cancelled_by   uuid,
  cancelled_at   timestamptz,
  reminder_24h_at timestamptz,
  reminder_1h_at  timestamptz,
  created_at     timestamptz not null default now(),
  check (ends_at > starts_at),
  constraint bookings_sin_solape exclude using gist (
    provider_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status = 'confirmada')
);
create index if not exists bookings_provider_idx on public.bookings (provider_id, starts_at);
create index if not exists bookings_client_idx on public.bookings (client_id, starts_at);

-- Uso del asistente (sin guardar el texto de las conversaciones).
create table if not exists public.ai_usage_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  via         text not null,            -- 'regla' | 'ia'
  herramientas text,
  tokens_in   integer not null default 0,
  tokens_out  integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists ai_usage_log_user_idx on public.ai_usage_log (user_id, created_at);

-- Solo el servidor lee y escribe en estas tablas (RLS activa y sin políticas).
alter table public.provider_availability enable row level security;
alter table public.provider_time_off enable row level security;
alter table public.bookings enable row level security;
alter table public.ai_usage_log enable row level security;
revoke all on public.provider_availability, public.provider_time_off, public.bookings, public.ai_usage_log from anon, authenticated;
