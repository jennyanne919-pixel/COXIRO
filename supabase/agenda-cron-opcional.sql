-- OPCIONAL: recordatorios cada 10 minutos (necesario para el aviso de 1 hora).
-- Con el plan gratuito de Vercel el recordatorio de 24 h ya funciona (una vez al día).
-- Requiere las extensiones pg_cron y pg_net (Supabase → Database → Extensions).
-- Sustituye TU_CRON_SECRET por el valor de CRON_SECRET que tienes en Vercel.
-- Ejecutar solo cuando quieras activarlo.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'coxiro-recordatorios',
  '*/10 * * * *',
  $$
  select net.http_get(
    url := 'https://www.coxiro.es/api/cron/recordatorios',
    headers := jsonb_build_object('authorization', 'Bearer TU_CRON_SECRET')
  );
  $$
);
-- Para desactivarlo: select cron.unschedule('coxiro-recordatorios');
