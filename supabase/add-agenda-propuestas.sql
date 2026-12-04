-- Fase 62: el profesional puede PROPONER una cita a un cliente suyo; el cliente
-- la acepta o responde que no le va bien. Aditivo y repetible.
-- Ejecutar ANTES de subir el código.

-- Nuevo estado "propuesta" (pendiente de respuesta del cliente).
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings
  add constraint bookings_status_check check (status in ('confirmada', 'cancelada', 'propuesta'));

-- Mensaje del profesional al proponer y respuesta del cliente si no le encaja.
alter table public.bookings add column if not exists nota text;
alter table public.bookings add column if not exists respuesta text;

-- Una propuesta pendiente también reserva el hueco: no se pueden solapar
-- citas confirmadas ni propuestas del mismo profesional.
alter table public.bookings drop constraint if exists bookings_sin_solape;
alter table public.bookings
  add constraint bookings_sin_solape exclude using gist (
    provider_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status in ('confirmada', 'propuesta'));
