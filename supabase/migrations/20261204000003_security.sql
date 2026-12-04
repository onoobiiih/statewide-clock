-- StateWide Clock — row level security, grants, storage, realtime

alter table public.company_settings    enable row level security;
alter table public.teams               enable row level security;
alter table public.profiles            enable row level security;
alter table public.work_sites          enable row level security;
alter table public.site_assignments    enable row level security;
alter table public.shifts              enable row level security;
alter table public.time_events         enable row level security;
alter table public.location_pings      enable row level security;
alter table public.correction_requests enable row level security;
alter table public.notifications       enable row level security;
alter table public.audit_log           enable row level security;

-- Settings: everyone signed in can read (apps need ping interval, selfie rule...), admins update
create policy settings_read   on public.company_settings for select to authenticated using (true);
create policy settings_update on public.company_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Teams
create policy teams_read  on public.teams for select to authenticated using (true);
create policy teams_admin on public.teams for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- Profiles: employees read only themselves; admins read/update all.
-- Inserts happen only through the admin-users Edge Function (service role) — no self sign-up.
create policy profiles_self_read  on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_admin_upd  on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Work sites: employees see the sites they are assigned to
create policy sites_read on public.work_sites for select to authenticated
  using (public.is_admin() or exists (select 1 from public.site_assignments sa
                                      where sa.site_id = work_sites.id and sa.employee_id = auth.uid()));
create policy sites_admin_ins on public.work_sites for insert to authenticated with check (public.is_admin());
create policy sites_admin_upd on public.work_sites for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy sites_admin_del on public.work_sites for delete to authenticated using (public.is_admin());

create policy assign_read  on public.site_assignments for select to authenticated using (employee_id = auth.uid() or public.is_admin());
create policy assign_admin_ins on public.site_assignments for insert to authenticated with check (public.is_admin());
create policy assign_admin_del on public.site_assignments for delete to authenticated using (public.is_admin());

-- Time data: read-only from the client; all writes go through SECURITY DEFINER functions
create policy shifts_read   on public.shifts         for select to authenticated using (employee_id = auth.uid() or public.is_admin());
create policy events_read   on public.time_events    for select to authenticated using (employee_id = auth.uid() or public.is_admin());
create policy pings_read    on public.location_pings for select to authenticated using (employee_id = auth.uid() or public.is_admin());

-- Correction requests: employees create & read their own; reviews via review_correction()
create policy corr_read   on public.correction_requests for select to authenticated using (employee_id = auth.uid() or public.is_admin());
create policy corr_insert on public.correction_requests for insert to authenticated with check (employee_id = auth.uid() or public.is_admin());

-- Notifications: personal ones + broadcast-to-admins ones
create policy notif_read on public.notifications for select to authenticated
  using (recipient_id = auth.uid() or (recipient_id is null and public.is_admin()));
create policy notif_mark_read on public.notifications for update to authenticated
  using (recipient_id = auth.uid() or (recipient_id is null and public.is_admin()))
  with check (recipient_id = auth.uid() or (recipient_id is null and public.is_admin()));

-- Audit log: admins read only; nobody edits
create policy audit_read on public.audit_log for select to authenticated using (public.is_admin());

-- Column-level hardening: clients may only flip read_at on notifications
revoke update on public.notifications from authenticated;
grant  update (read_at) on public.notifications to authenticated;

-- Functions: lock down internal helpers
revoke execute on function public._apply_event_correction(uuid, uuid, public.event_type, timestamptz, public.event_source, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.audit(text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.run_monitoring_checks() from public, anon, authenticated;
revoke execute on function public.purge_old_locations() from public, anon, authenticated;
revoke execute on function public.clock_event(public.event_type, uuid, double precision, double precision, double precision, boolean, uuid, timestamptz, boolean, text) from public, anon;
revoke execute on function public.report_locations(jsonb) from public, anon;
grant  execute on function public.request_password_reset(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage buckets (private; apps use signed URLs)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values
      ('avatars', 'avatars', false), ('site-photos', 'site-photos', false), ('selfies', 'selfies', false)
    on conflict (id) do nothing;

    execute $p$create policy "read avatars and site photos" on storage.objects for select to authenticated
             using (bucket_id in ('avatars', 'site-photos'))$p$;
    execute $p$create policy "admins manage avatars and site photos" on storage.objects for all to authenticated
             using (bucket_id in ('avatars', 'site-photos') and public.is_admin())
             with check (bucket_id in ('avatars', 'site-photos') and public.is_admin())$p$;
    execute $p$create policy "employees upload own selfies" on storage.objects for insert to authenticated
             with check (bucket_id = 'selfies' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "read own selfies, admins read all" on storage.objects for select to authenticated
             using (bucket_id = 'selfies' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Realtime (respects RLS)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.shifts, public.time_events, public.location_pings, public.notifications,
      public.correction_requests, public.work_sites, public.site_assignments, public.profiles;
  end if;
end $$;
