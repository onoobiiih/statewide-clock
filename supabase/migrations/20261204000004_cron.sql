-- StateWide Clock — scheduled jobs (pg_cron is available on every Supabase project)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('statewide-monitoring', '*/2 * * * *', 'select public.run_monitoring_checks()');
    perform cron.schedule('statewide-retention',  '17 4 * * *',  'select public.purge_old_locations()');
  else
    raise notice 'pg_cron not available: schedule public.run_monitoring_checks() every 2 minutes yourself';
  end if;
end $$;
