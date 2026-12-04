-- =============================================================================
-- ONOOBI Timesheet 3.0 — Multi-Company Workforce Management
-- Migration from the single-company StateWide Clock schema to a multi-tenant schema.
--  * full backup of every table in schema backup_v2 (see 20261204000005_multitenant_down.sql)
--  * StateWide becomes the first company (SW-10482); every existing row is linked to it
--  * company_id on every tenant-owned table, RLS rewritten around company membership
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Backup (kept until manually dropped)
-- ---------------------------------------------------------------------------
create schema if not exists backup_v2;
do $$
declare t text;
begin
  foreach t in array array['company_settings','teams','profiles','work_sites','site_assignments','shifts',
                           'time_events','location_pings','correction_requests','notifications','audit_log'] loop
    execute format('drop table if exists backup_v2.%I', t);
    execute format('create table backup_v2.%I as table public.%I', t, t);
  end loop;
end $$;
revoke all on schema backup_v2 from public;

-- ---------------------------------------------------------------------------
-- 1. Remove single-company policies and functions that change shape
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    for r in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
             and policyname in ('read avatars and site photos', 'admins manage avatars and site photos',
                                'employees upload own selfies', 'read own selfies, admins read all') loop
      execute format('drop policy %I on storage.objects', r.policyname);
    end loop;
  end if;
end $$;

drop view if exists public.v_shift_intervals;
drop view if exists public.v_effective_events;
drop function if exists public.clock_event(public.event_type, uuid, double precision, double precision, double precision, boolean, uuid, timestamptz, boolean, text);
drop function if exists public.hours_daily(date, date, uuid);
drop function if exists public.dashboard_stats();
drop function if exists public.request_password_reset(text);
drop function if exists public.company_tz();
drop function if exists public.local_date(timestamptz);
drop function if exists public.notify(uuid, text, text, text, jsonb, text) cascade;

-- ---------------------------------------------------------------------------
-- 2. Platform level
-- ---------------------------------------------------------------------------
create type public.company_status as enum ('pending', 'trial', 'active', 'suspended', 'rejected');
create type public.member_role    as enum ('owner', 'admin', 'manager', 'supervisor', 'employee');
create type public.member_status  as enum ('active', 'suspended', 'inactive');

create table public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.platform_settings (
  id                     int primary key default 1 check (id = 1),
  company_approval_mode  text not null default 'manual' check (company_approval_mode in ('auto', 'manual')),
  default_trial_days     int  not null default 14 check (default_trial_days between 0 and 365),
  maintenance_mode       boolean not null default false,
  maintenance_message    text,
  announcement           text,
  announcement_at        timestamptz,
  updated_at             timestamptz not null default now()
);
insert into public.platform_settings (id) values (1);

create table public.plans (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique check (code ~ '^[a-z0-9_-]{2,30}$'),
  name                 text not null,
  description          text,
  price_monthly_cents  int check (price_monthly_cents >= 0),   -- null = not configured yet
  price_yearly_cents   int check (price_yearly_cents >= 0),
  currency             text not null default 'USD',
  max_employees        int,                                    -- null = unlimited
  max_admins           int,
  storage_mb           int,
  features             jsonb not null default '{}'::jsonb,
  trial_days           int not null default 14,
  active               boolean not null default true,
  sort                 int not null default 0,
  stripe_price_monthly text,
  stripe_price_yearly  text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
insert into public.plans (code, name, description, max_employees, max_admins, storage_mb, sort, features) values
  ('starter',      'Starter',      'For small businesses.',                                   10,   2,   1024, 1, '{"geofencing":true,"live_map":true,"reports":true}'),
  ('professional', 'Professional', 'Larger teams and advanced features.',                     50,   5,   5120, 2, '{"geofencing":true,"live_map":true,"reports":true,"branding":true}'),
  ('business',     'Business',     'Multiple teams, supervisors and projects.',               200, 20,  20480, 3, '{"geofencing":true,"live_map":true,"reports":true,"branding":true,"supervisors":true}'),
  ('enterprise',   'Enterprise',   'Large operations and custom needs.',                      null, null, null, 4, '{"geofencing":true,"live_map":true,"reports":true,"branding":true,"supervisors":true,"support_priority":true}');

create table public.companies (
  id                     uuid primary key default gen_random_uuid(),
  code                   text not null unique check (code ~ '^[A-Z]{2,3}-[0-9]{5}$'),
  trade_name             text not null check (length(trim(trade_name)) between 2 and 120),
  legal_name             text,
  owner_name             text,
  admin_contact_name     text,
  email                  text,
  phone                  text,
  address                text,
  city                   text,
  state                  text,
  zip_code               text,
  country                text not null default 'US',
  website                text,
  industry               text,
  industry_other         text,
  employee_estimate      int,
  ein                    text,
  license_number         text,
  insurance_info         text,
  language               text not null default 'en' check (language in ('en', 'pt', 'es')),
  timezone               text not null default 'America/New_York',
  currency               text not null default 'USD',
  payment_preference     text,
  billing_info           jsonb not null default '{}'::jsonb,
  status                 public.company_status not null default 'pending',
  status_reason          text,
  plan_id                uuid references public.plans(id),
  billing_cycle          text not null default 'monthly' check (billing_cycle in ('monthly', 'yearly')),
  trial_ends_at          timestamptz,
  stripe_customer_id     text,
  stripe_subscription_id text,
  subscription_status    text,
  -- branding: display_name, primary, secondary, accent, button_style (rounded|pill|square),
  -- theme (system|light|dark), logo_path, logo_light_path, logo_dark_path, cover_path, slogan,
  -- contact_email, contact_phone, contact_website
  branding               jsonb not null default '{}'::jsonb,
  approved_at            timestamptz,
  approved_by            uuid,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index on public.companies (status);

create table public.support_sessions (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  admin_id    uuid not null references auth.users(id) on delete cascade,
  reason      text not null check (length(trim(reason)) >= 10),
  expires_at  timestamptz not null,
  ended_at    timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.support_sessions (company_id, admin_id, expires_at);

-- Company ID like "SW-10482": initials of the trade name + 5 random digits
create or replace function public.generate_company_code(p_name text) returns text
language plpgsql volatile set search_path = public as $$
declare
  words text[] := regexp_split_to_array(upper(regexp_replace(coalesce(p_name, ''), '[^A-Za-z ]', '', 'g')), '\s+');
  prefix text;
  candidate text;
begin
  words := array_remove(words, '');
  if array_length(words, 1) >= 2 then prefix := left(words[1], 1) || left(words[2], 1);
  elsif array_length(words, 1) = 1 and length(words[1]) >= 2 then prefix := left(words[1], 2);
  else prefix := 'CO'; end if;
  loop
    candidate := prefix || '-' || lpad((10000 + floor(random() * 89999))::int::text, 5, '0');
    exit when not exists (select 1 from public.companies where code = candidate);
  end loop;
  return candidate;
end $$;

-- ---------------------------------------------------------------------------
-- 3. StateWide becomes the first company
-- ---------------------------------------------------------------------------
insert into public.companies (code, trade_name, legal_name, status, timezone, language, plan_id, approved_at, branding)
select 'SW-10482', coalesce(nullif(s.company_name, ''), 'StateWide'), null, 'active', s.timezone, 'en',
       (select id from public.plans where code = 'business'), now(),
       jsonb_build_object('display_name', coalesce(nullif(s.company_name, ''), 'StateWide'),
                          'primary', '#D7262E', 'secondary', '#1F2937', 'accent', '#F59E0B',
                          'button_style', 'rounded', 'theme', 'system')
from public.company_settings s where s.id = 1;

-- ---------------------------------------------------------------------------
-- 4. Per-company settings
-- ---------------------------------------------------------------------------
alter table public.company_settings add column company_id uuid references public.companies(id) on delete cascade;
update public.company_settings set company_id = (select id from public.companies where code = 'SW-10482');
alter table public.company_settings drop constraint company_settings_pkey;
alter table public.company_settings drop constraint if exists company_settings_id_check;
alter table public.company_settings alter column company_id set not null;
alter table public.company_settings add primary key (company_id);
alter table public.company_settings drop column id, drop column company_name, drop column timezone;
alter table public.company_settings add column travel_counts_for_overtime boolean not null default true;

-- ---------------------------------------------------------------------------
-- 5. company_id on every tenant-owned table
-- ---------------------------------------------------------------------------
do $$
declare t text; sw uuid := (select id from public.companies where code = 'SW-10482');
begin
  foreach t in array array['teams','work_sites','site_assignments','shifts','time_events','location_pings',
                           'correction_requests','notifications','audit_log'] loop
    execute format('alter table public.%I add column company_id uuid references public.companies(id) on delete cascade', t);
    execute format('update public.%I set company_id = %L', t, sw);
  end loop;
end $$;
alter table public.teams               alter column company_id set not null;
alter table public.work_sites          alter column company_id set not null;
alter table public.site_assignments    alter column company_id set not null;
alter table public.shifts              alter column company_id set not null;
alter table public.time_events         alter column company_id set not null;
alter table public.location_pings      alter column company_id set not null;
alter table public.correction_requests alter column company_id set not null;
-- notifications.company_id / audit_log.company_id stay nullable (null = platform level)

alter table public.teams drop constraint if exists teams_name_key;
alter table public.teams add constraint teams_company_name_key unique (company_id, name);
create index on public.teams (company_id);
create index on public.work_sites (company_id);
create index on public.site_assignments (company_id);
create index on public.shifts (company_id, clock_in_at desc);
create index on public.time_events (company_id, event_time);
create index on public.location_pings (company_id, recorded_at);
create index on public.correction_requests (company_id, status);
create index on public.notifications (company_id, created_at desc);
create index on public.audit_log (company_id, created_at desc);

-- Job sites: richer project data
alter table public.work_sites
  add column job_site_code text,
  add column site_type     text,
  add column client_name   text,
  add column supervisor_id uuid references public.profiles(id) on delete set null,
  add column notes         text;
create unique index work_sites_company_code on public.work_sites (company_id, job_site_code) where job_site_code is not null;

-- ---------------------------------------------------------------------------
-- 6. People: profile = the person, membership = the person's job at one company
-- ---------------------------------------------------------------------------
create table public.memberships (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  user_id          uuid not null references public.profiles(id) on delete cascade,
  role             public.member_role not null default 'employee',
  status           public.member_status not null default 'active',
  permissions      jsonb not null default '{}'::jsonb,
  username         text not null check (username ~ '^[a-z0-9._-]{3,40}$'),
  employee_number  text,
  job_title        text,
  department       text,
  specialty        text,
  hire_date        date,
  employment_type  text check (employment_type is null or employment_type in ('full_time','part_time','contractor','temporary','seasonal')),
  hourly_rate      numeric(8,2) not null default 0 check (hourly_rate >= 0),
  supervisor_id    uuid references public.profiles(id) on delete set null,
  team_id          uuid references public.teams(id) on delete set null,
  schedule         jsonb not null default '{}'::jsonb,
  custom_fields    jsonb not null default '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (company_id, user_id),
  unique (company_id, username)
);
create unique index memberships_company_empno on public.memberships (company_id, employee_number) where employee_number is not null;
create index on public.memberships (user_id);

insert into public.memberships (company_id, user_id, role, status, username, employee_number, job_title,
                                hourly_rate, team_id, schedule)
select (select id from public.companies where code = 'SW-10482'), p.id,
       case when p.role = 'admin' then 'owner'::public.member_role else 'employee'::public.member_role end,
       case when p.blocked then 'suspended'::public.member_status
            when not p.active then 'inactive'::public.member_status else 'active'::public.member_status end,
       p.username, p.employee_number, p.job_title, p.hourly_rate, p.team_id, p.schedule
from public.profiles p;

-- Synthetic employee logins move to the per-company domain: user@sw-10482.employees.onoobi.app
update auth.users u set email = lower(m.username) || '@sw-10482.employees.onoobi.app'
from public.memberships m
where m.user_id = u.id and u.email like '%@employees.statewideclock.app';
update auth.identities i set identity_data = i.identity_data || jsonb_build_object('email', u.email)
from auth.users u where u.id = i.user_id and i.provider = 'email' and u.email like '%@sw-10482.employees.onoobi.app';

alter table public.profiles add column email text;
update public.profiles p set email = u.email from auth.users u where u.id = p.id and u.email not like '%.employees.onoobi.app';
alter table public.profiles
  drop column role, drop column username, drop column employee_number, drop column job_title,
  drop column team_id, drop column hourly_rate, drop column schedule, drop column active, drop column blocked;

-- type public.user_role is kept: backup_v2.profiles still uses it

-- ---------------------------------------------------------------------------
-- 7. Authorization helpers (all SECURITY DEFINER, all keyed on auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function public.role_default_permissions(p_role public.member_role) returns jsonb
language sql immutable set search_path = public as $$
  select case p_role
    when 'owner'      then '{"employees.manage":true,"sites.manage":true,"timesheets.approve":true,"reports.view":true,"payroll.view":true,"map.view":true,"branding.manage":true,"settings.manage":true,"billing.manage":true}'::jsonb
    when 'admin'      then '{"employees.manage":true,"sites.manage":true,"timesheets.approve":true,"reports.view":true,"payroll.view":true,"map.view":true,"branding.manage":true,"settings.manage":true,"billing.manage":false}'::jsonb
    when 'manager'    then '{"employees.manage":true,"sites.manage":true,"timesheets.approve":true,"reports.view":true,"payroll.view":true,"map.view":true,"branding.manage":false,"settings.manage":false,"billing.manage":false}'::jsonb
    when 'supervisor' then '{"employees.manage":false,"sites.manage":false,"timesheets.approve":true,"reports.view":true,"payroll.view":false,"map.view":true,"branding.manage":false,"settings.manage":false,"billing.manage":false}'::jsonb
    else '{}'::jsonb end;
$$;

-- active membership of the caller in a company whose environment is open (pending/rejected companies: owner only)
create or replace function public.my_role(p_company uuid) returns public.member_role
language sql stable security definer set search_path = public as $$
  select m.role from public.memberships m join public.companies c on c.id = m.company_id
  where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'active'
    and (c.status in ('trial', 'active', 'suspended') or m.role = 'owner');
$$;

create or replace function public.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$ select public.my_role(p_company) is not null; $$;

create or replace function public.is_staff(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(p_company) in ('owner', 'admin', 'manager', 'supervisor'), false);
$$;

create or replace function public.can(p_company uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when m.role in ('owner', 'admin') and p_perm <> 'billing.manage' then true
                else coalesce((m.permissions ->> p_perm)::boolean,
                              (public.role_default_permissions(m.role) ->> p_perm)::boolean, false) end
    from public.memberships m join public.companies c on c.id = m.company_id
    where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'active'
      and (c.status in ('trial', 'active', 'suspended') or m.role = 'owner')), false);
$$;

-- time-limited, justified and audited support access for ONOOBI staff (read-only)
create or replace function public.has_support_access(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() and exists (
    select 1 from public.support_sessions s where s.company_id = p_company and s.admin_id = auth.uid()
      and s.ended_at is null and s.expires_at > now());
$$;

create or replace function public.can_view(p_company uuid, p_perm text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select (case when p_perm is null then public.is_staff(p_company) else public.can(p_company, p_perm) end)
         or public.has_support_access(p_company);
$$;

-- company is writable for operations (suspended companies keep read-only access to history)
create or replace function public.company_writable(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.companies where id = p_company and status in ('trial', 'active'));
$$;

create or replace function public.company_tz(p_company uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select timezone from public.companies where id = p_company), 'America/New_York');
$$;

create or replace function public.local_date(p_company uuid, ts timestamptz) returns date
language sql stable set search_path = public as $$ select (ts at time zone public.company_tz(p_company))::date; $$;

-- Two people share a company and the caller is staff there (used for profile visibility)
create or replace function public.staff_can_see_user(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships them
                 where them.user_id = p_user and public.can_view(them.company_id));
$$;

-- ---------------------------------------------------------------------------
-- 8. Notifications & audit (company aware)
-- recipient null + company set  → company managers (owner/admin/manager)
-- recipient null + company null → ONOOBI platform admins
-- ---------------------------------------------------------------------------
create or replace function public.notify(p_company uuid, p_recipient uuid, p_type text, p_title text, p_body text,
                                         p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (company_id, recipient_id, type, title, body, data, dedupe_key)
  values (p_company, p_recipient, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb), p_dedupe)
  on conflict (dedupe_key) do nothing;
end $$;

create or replace function public.audit_company(p_company uuid, p_action text, p_entity text, p_entity_id text,
                                                p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (company_id, actor_id, action, entity, entity_id, before, after)
  values (p_company, auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after);
$$;

create or replace function public.audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (company_id, actor_id, action, entity, entity_id, before, after)
  values (coalesce((p_after ->> 'company_id')::uuid, (p_before ->> 'company_id')::uuid),
          auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after);
$$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text; v_row jsonb := to_jsonb(coalesce(new, old));
begin
  if tg_table_name = 'profiles' and tg_op = 'UPDATE' then
    if auth.uid() = (to_jsonb(new) ->> 'id')::uuid then return new; end if;  -- self-service preferences
  end if;
  v_id := coalesce(v_row ->> 'id', (v_row ->> 'site_id') || ':' || (v_row ->> 'employee_id'), v_row ->> 'company_id');
  insert into public.audit_log (company_id, actor_id, action, entity, entity_id, before, after)
  values (case when tg_table_name = 'companies' then (v_row ->> 'id')::uuid else (v_row ->> 'company_id')::uuid end,
          auth.uid(), lower(tg_op), tg_table_name, v_id,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger trg_audit_memberships after insert or update or delete on public.memberships for each row execute function public.audit_row();
create trigger trg_audit_companies   after update                     on public.companies   for each row execute function public.audit_row();
create trigger trg_audit_teams       after insert or update or delete on public.teams       for each row execute function public.audit_row();
create trigger trg_memberships_touch before update on public.memberships for each row execute function public.touch_updated_at();
create trigger trg_companies_touch   before update on public.companies   for each row execute function public.touch_updated_at();
create trigger trg_plans_touch       before update on public.plans       for each row execute function public.touch_updated_at();

-- site assignment rows inherit the site's company (cannot be forged)
create or replace function public.set_assignment_company() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select company_id into new.company_id from public.work_sites where id = new.site_id;
  if not exists (select 1 from public.memberships where company_id = new.company_id and user_id = new.employee_id) then
    raise exception 'employee does not belong to this company';
  end if;
  return new;
end $$;
create trigger trg_assignment_company before insert on public.site_assignments
  for each row execute function public.set_assignment_company();

create or replace function public.notify_site_assigned() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_site public.work_sites;
begin
  select * into v_site from public.work_sites where id = new.site_id;
  perform public.notify(v_site.company_id, new.employee_id, 'site_assigned', 'New job site',
    'You were assigned to ' || v_site.name || coalesce(' — ' || v_site.city, '') || '.',
    jsonb_build_object('site_id', v_site.id, 'site_name', v_site.name));
  return new;
end $$;

create or replace function public.notify_correction_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select full_name into v_name from public.profiles where id = new.employee_id;
  perform public.notify(new.company_id, null, 'correction_request', 'Time correction request',
    v_name || ' requested a correction for ' || new.work_date || '.',
    jsonb_build_object('request_id', new.id, 'employee_id', new.employee_id, 'employee_name', v_name, 'work_date', new.work_date));
  return new;
end $$;

create or replace function public.guard_correction_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role
  if not public.can(new.company_id, 'timesheets.approve') then
    new.employee_id := auth.uid();
    new.status := 'pending';
    new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
  end if;
  if not exists (select 1 from public.memberships where company_id = new.company_id and user_id = new.employee_id) then
    raise exception 'employee does not belong to this company';
  end if;
  if new.shift_id is not null and not exists (select 1 from public.shifts where id = new.shift_id
                                                and employee_id = new.employee_id and company_id = new.company_id) then
    raise exception 'shift does not belong to this employee';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Views
-- ---------------------------------------------------------------------------
create view public.v_effective_events with (security_invoker = true) as
  select * from public.time_events where superseded_by is null and validation_status <> 'rejected';

create view public.v_shift_intervals with (security_invoker = true) as
with ev as (
  select e.*, lead(e.event_time) over (partition by e.shift_id order by e.event_time, e.created_at) as next_time
  from public.v_effective_events e
)
select ev.company_id, ev.shift_id, ev.employee_id,
       case ev.type when 'start_break' then 'break' when 'site_depart' then 'travel' else 'work' end as kind,
       ev.site_id, ev.target_site_id, ev.event_time as started_at,
       coalesce(ev.next_time, case when s.status <> 'closed' then now() end) as ended_at,
       extract(epoch from coalesce(ev.next_time, case when s.status <> 'closed' then now() end) - ev.event_time) / 60.0 as minutes,
       ev.validation_status = 'pending' as pending
from ev join public.shifts s on s.id = ev.shift_id
where ev.type <> 'clock_out';

-- ---------------------------------------------------------------------------
-- 10. Time clock (company scoped)
-- ---------------------------------------------------------------------------
create or replace function public.clock_event(
  p_company_id    uuid,
  p_type          public.event_type,
  p_site_id       uuid             default null,
  p_lat           double precision default null,
  p_lng           double precision default null,
  p_accuracy      double precision default null,
  p_is_mocked     boolean          default false,
  p_client_uuid   uuid             default null,
  p_client_time   timestamptz      default null,
  p_offline       boolean          default false,
  p_selfie_path   text             default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_prof public.profiles; v_mem public.memberships; v_set public.company_settings;
  v_site public.work_sites; v_shift public.shifts; v_dup public.time_events;
  v_now timestamptz := now(); v_time timestamptz; v_dist double precision;
  v_status public.validation_status := 'valid'; v_source public.event_source := 'app';
  v_site_for_event uuid; v_target uuid; v_new_status public.shift_status; v_last timestamptz;
  v_event_id uuid; v_geo_site uuid;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'not_authenticated'); end if;
  select * into v_mem from public.memberships where company_id = p_company_id and user_id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if v_mem.status <> 'active' then return jsonb_build_object('ok', false, 'error', 'account_disabled'); end if;
  if not public.company_writable(p_company_id) then return jsonb_build_object('ok', false, 'error', 'company_inactive'); end if;
  select * into v_prof from public.profiles where id = v_uid;

  if p_client_uuid is not null then
    select * into v_dup from public.time_events where client_uuid = p_client_uuid;
    if found then
      return jsonb_build_object('ok', true, 'duplicate', true, 'event_id', v_dup.id, 'shift_id', v_dup.shift_id);
    end if;
  end if;

  select * into v_set from public.company_settings where company_id = p_company_id;

  if p_offline then
    if p_client_time is null then return jsonb_build_object('ok', false, 'error', 'client_time_required'); end if;
    if p_client_time > v_now + interval '2 minutes' then return jsonb_build_object('ok', false, 'error', 'client_time_in_future'); end if;
    if p_client_time < v_now - make_interval(hours => v_set.offline_max_age_hours) then
      return jsonb_build_object('ok', false, 'error', 'offline_record_too_old');
    end if;
    v_time := least(p_client_time, v_now); v_status := 'pending'; v_source := 'offline_sync';
  else
    v_time := v_now;
  end if;

  if p_is_mocked and v_set.block_mocked_location then
    perform public.notify(p_company_id, null, 'mock_location', 'Simulated GPS detected',
      v_prof.full_name || ' tried to clock with a simulated location.',
      jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name),
      'mock:' || v_uid || ':' || to_char(v_now, 'YYYYMMDDHH24'));
    return jsonb_build_object('ok', false, 'error', 'mocked_location');
  end if;

  if v_set.require_selfie and p_type in ('clock_in', 'clock_out') and p_selfie_path is null then
    return jsonb_build_object('ok', false, 'error', 'selfie_required');
  end if;
  if p_selfie_path is not null and p_selfie_path not like p_company_id::text || '/' || v_uid::text || '/%' then
    return jsonb_build_object('ok', false, 'error', 'invalid_selfie_path');
  end if;

  -- one open shift per person (across companies: nobody works two shifts at once)
  select * into v_shift from public.shifts where employee_id = v_uid and status <> 'closed' for update;

  if p_type = 'clock_in' then
    if found then
      return jsonb_build_object('ok', false, 'error',
        case when v_shift.company_id = p_company_id then 'already_clocked_in' else 'clocked_in_other_company' end);
    end if;
    v_geo_site := p_site_id; v_new_status := 'working';
  else
    if not found or v_shift.company_id <> p_company_id then return jsonb_build_object('ok', false, 'error', 'not_clocked_in'); end if;
    if p_type = 'start_break' and v_shift.status <> 'working'   then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'end_break'   and v_shift.status <> 'break'     then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'site_depart' and v_shift.status <> 'working'   then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'site_arrive' and v_shift.status <> 'traveling' then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    v_new_status := case p_type when 'start_break' then 'break' when 'end_break' then 'working'
                                when 'site_depart' then 'traveling' when 'site_arrive' then 'working' else 'closed' end;
    if p_type = 'site_arrive' then v_geo_site := p_site_id; end if;
    select max(event_time) into v_last from public.v_effective_events where shift_id = v_shift.id;
    if v_last is not null and v_time < v_last then
      if p_offline then return jsonb_build_object('ok', false, 'error', 'out_of_order'); end if;
      v_time := v_last;
    end if;
  end if;

  if p_type in ('clock_in', 'site_arrive') then
    if v_geo_site is null then return jsonb_build_object('ok', false, 'error', 'site_required'); end if;
    select * into v_site from public.work_sites where id = v_geo_site and company_id = p_company_id and deleted_at is null;
    if not found or not v_site.active then return jsonb_build_object('ok', false, 'error', 'site_inactive'); end if;
    if not exists (select 1 from public.site_assignments where site_id = v_site.id and employee_id = v_uid) then
      return jsonb_build_object('ok', false, 'error', 'site_not_authorized');
    end if;
    if (v_site.start_date is not null and public.local_date(p_company_id, v_time) < v_site.start_date)
       or (v_site.end_date is not null and public.local_date(p_company_id, v_time) > v_site.end_date) then
      return jsonb_build_object('ok', false, 'error', 'site_out_of_period');
    end if;
    if p_lat is null or p_lng is null then return jsonb_build_object('ok', false, 'error', 'location_required'); end if;
    if p_accuracy is null or p_accuracy > v_set.max_gps_accuracy_m then
      return jsonb_build_object('ok', false, 'error', 'gps_inaccurate',
        'accuracy_m', round(coalesce(p_accuracy, -1)::numeric, 0), 'max_accuracy_m', v_set.max_gps_accuracy_m);
    end if;
    v_dist := public.haversine_m(p_lat, p_lng, v_site.latitude, v_site.longitude);
    if v_dist > v_site.radius_m then
      return jsonb_build_object('ok', false, 'error', 'outside_geofence', 'distance_m', round(v_dist::numeric, 0),
                                'radius_m', v_site.radius_m, 'site_name', v_site.name);
    end if;
  end if;

  if p_type = 'site_depart' then
    if p_site_id is null then return jsonb_build_object('ok', false, 'error', 'site_required'); end if;
    if p_site_id = v_shift.current_site_id then return jsonb_build_object('ok', false, 'error', 'same_site'); end if;
    if not exists (select 1 from public.site_assignments sa join public.work_sites w on w.id = sa.site_id
                   where sa.site_id = p_site_id and sa.employee_id = v_uid and w.company_id = p_company_id
                     and w.active and w.deleted_at is null) then
      return jsonb_build_object('ok', false, 'error', 'site_not_authorized');
    end if;
    v_target := p_site_id;
  end if;

  if p_type = 'clock_in' then
    if exists (select 1 from public.shifts where employee_id = v_uid and clock_out_at > v_time) then
      return jsonb_build_object('ok', false, 'error', 'overlaps_previous_shift');
    end if;
    begin
      insert into public.shifts (company_id, employee_id, status, current_site_id, clock_in_at, has_pending,
                                 last_lat, last_lng, last_accuracy_m, last_seen_at)
      values (p_company_id, v_uid, 'working', v_site.id, v_time, v_status = 'pending', p_lat, p_lng, p_accuracy,
              case when p_lat is not null then v_now end)
      returning * into v_shift;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_clocked_in');
    end;
  end if;

  v_site_for_event := case when p_type in ('clock_in', 'site_arrive') then v_site.id else v_shift.current_site_id end;
  if v_dist is null and p_lat is not null and v_site_for_event is not null then
    select public.haversine_m(p_lat, p_lng, latitude, longitude) into v_dist from public.work_sites where id = v_site_for_event;
  end if;

  insert into public.time_events (company_id, shift_id, employee_id, type, site_id, target_site_id, event_time,
                                  server_received_at, client_time, latitude, longitude, accuracy_m, distance_m,
                                  is_mocked, source, validation_status, client_uuid, selfie_path, created_by)
  values (p_company_id, v_shift.id, v_uid, p_type, v_site_for_event, v_target, v_time, v_now, p_client_time,
          p_lat, p_lng, p_accuracy, v_dist, coalesce(p_is_mocked, false), v_source, v_status, p_client_uuid,
          p_selfie_path, v_uid)
  returning id into v_event_id;

  update public.shifts set
    status = v_new_status,
    current_site_id = case when p_type = 'site_depart' then null
                           when p_type in ('clock_in', 'site_arrive') then v_site.id else current_site_id end,
    clock_out_at = case when p_type = 'clock_out' then v_time else clock_out_at end,
    has_pending = has_pending or v_status = 'pending',
    outside_area = case when p_type in ('clock_in', 'site_arrive', 'site_depart', 'clock_out') then false else outside_area end,
    last_lat = coalesce(p_lat, last_lat), last_lng = coalesce(p_lng, last_lng),
    last_accuracy_m = coalesce(p_accuracy, last_accuracy_m),
    last_seen_at = case when p_lat is not null then v_now else last_seen_at end,
    gps_lost_notified = case when p_lat is not null then false else gps_lost_notified end
  where id = v_shift.id;

  if p_type in ('clock_in', 'clock_out') then
    perform public.notify(p_company_id, null, p_type::text,
      case when p_type = 'clock_in' then 'Clock in' else 'Clock out' end,
      v_prof.full_name || case when p_type = 'clock_in' then ' started the day' else ' ended the day' end
        || coalesce(' at ' || (select name from public.work_sites where id = v_site_for_event), '') || '.',
      jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id,
                         'site_id', v_site_for_event, 'offline', p_offline));
  end if;

  return jsonb_build_object('ok', true, 'event_id', v_event_id, 'shift_id', v_shift.id, 'status', v_new_status,
                            'event_time', v_time, 'validation_status', v_status,
                            'distance_m', round(coalesce(v_dist, 0)::numeric, 0));
end $$;

create or replace function public.report_locations(p_points jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_shift public.shifts; v_site public.work_sites; v_prof public.profiles;
  p jsonb; v_lat double precision; v_lng double precision; v_acc double precision; v_t timestamptz;
  v_dist double precision; v_inside boolean; v_prev record; v_speed boolean; v_count int := 0;
  v_was_outside boolean; v_mocked boolean;
begin
  select * into v_shift from public.shifts where employee_id = v_uid and status <> 'closed' for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_open_shift', 'stop_tracking', true); end if;
  -- no tracking during unpaid breaks
  if v_shift.status = 'break' then return jsonb_build_object('ok', true, 'stored', 0, 'paused', true); end if;
  select * into v_prof from public.profiles where id = v_uid;
  v_was_outside := v_shift.outside_area;
  if v_shift.current_site_id is not null then select * into v_site from public.work_sites where id = v_shift.current_site_id; end if;

  for p in select * from jsonb_array_elements(coalesce(p_points, '[]'::jsonb)) order by (value ->> 't') loop
    v_lat := (p ->> 'lat')::double precision; v_lng := (p ->> 'lng')::double precision;
    v_acc := (p ->> 'accuracy')::double precision; v_mocked := coalesce((p ->> 'mocked')::boolean, false);
    v_t := least(coalesce((p ->> 't')::timestamptz, now()), now());
    continue when v_lat is null or v_lng is null or v_t < v_shift.clock_in_at;
    v_inside := null; v_dist := null;
    if v_site.id is not null then
      v_dist := public.haversine_m(v_lat, v_lng, v_site.latitude, v_site.longitude);
      v_inside := v_dist <= v_site.radius_m + least(coalesce(v_acc, 0), 50);
    end if;
    select latitude, longitude, recorded_at into v_prev from public.location_pings
     where shift_id = v_shift.id order by recorded_at desc limit 1;
    v_speed := v_prev.recorded_at is not null and v_t > v_prev.recorded_at and
               public.haversine_m(v_prev.latitude, v_prev.longitude, v_lat, v_lng)
                 / greatest(extract(epoch from v_t - v_prev.recorded_at), 1) > 70;
    insert into public.location_pings (company_id, shift_id, employee_id, latitude, longitude, accuracy_m, is_mocked,
                                       inside_area, distance_m, speed_flag, recorded_at)
    values (v_shift.company_id, v_shift.id, v_uid, v_lat, v_lng, v_acc, v_mocked, v_inside, v_dist, coalesce(v_speed, false), v_t);
    v_count := v_count + 1;
    if v_mocked or coalesce(v_speed, false) then
      perform public.notify(v_shift.company_id, null, 'mock_location', 'Suspicious GPS',
        v_prof.full_name || ' reported a simulated or implausible location.',
        jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id),
        'mockping:' || v_shift.id);
    end if;
    update public.shifts set last_lat = v_lat, last_lng = v_lng, last_accuracy_m = v_acc,
                             last_seen_at = greatest(coalesce(last_seen_at, v_t), v_t), gps_lost_notified = false,
                             outside_area = case when v_shift.status = 'working' and v_inside is not null then not v_inside else false end
     where id = v_shift.id;
    if v_shift.status = 'working' and v_inside = false and not v_was_outside then
      perform public.notify(v_shift.company_id, null, 'left_area', 'Left authorized area',
        v_prof.full_name || ' is ' || round(v_dist::numeric) || ' m from ' || v_site.name || '.',
        jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id,
                           'site_name', v_site.name, 'distance_m', round(v_dist::numeric)),
        'left:' || v_shift.id || ':' || to_char(v_t, 'YYYYMMDDHH24MI'));
      v_was_outside := true;
    elsif v_inside = true then v_was_outside := false;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'stored', v_count, 'outside_area', v_was_outside);
end $$;

-- ---------------------------------------------------------------------------
-- 11. Review actions (permission: timesheets.approve in the record's company)
-- ---------------------------------------------------------------------------
create or replace function public.validate_event(p_event_id uuid, p_valid boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ev public.time_events; v_after public.time_events;
begin
  select * into v_ev from public.time_events where id = p_event_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can(v_ev.company_id, 'timesheets.approve') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_ev.validation_status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'not_pending'); end if;
  update public.time_events set validation_status = case when p_valid then 'valid' else 'rejected' end::public.validation_status,
         note = coalesce(p_note, note) where id = p_event_id returning * into v_after;
  update public.shifts s set has_pending = exists (select 1 from public.time_events e where e.shift_id = s.id and e.validation_status = 'pending')
   where s.id = v_ev.shift_id;
  perform public.audit_company(v_ev.company_id, case when p_valid then 'validate_event' else 'reject_event' end,
                               'time_events', p_event_id::text, to_jsonb(v_ev), to_jsonb(v_after));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public._apply_event_correction(
  p_shift_id uuid, p_employee uuid, p_type public.event_type, p_time timestamptz,
  p_source public.event_source, p_correction uuid, p_note text, p_site uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_old public.time_events; v_new uuid; v_shift public.shifts;
begin
  select * into v_shift from public.shifts where id = p_shift_id for update;
  if p_type = 'clock_out' and p_time < (select max(event_time) from public.v_effective_events where shift_id = p_shift_id and type <> 'clock_out') then
    raise exception 'correction_time_invalid';
  end if;
  if p_type = 'clock_in' and p_time > (select min(event_time) from public.v_effective_events where shift_id = p_shift_id and type <> 'clock_in') then
    raise exception 'correction_time_invalid';
  end if;
  if p_time > now() then raise exception 'correction_time_invalid'; end if;
  if p_type in ('clock_in', 'clock_out') then
    select * into v_old from public.v_effective_events where shift_id = p_shift_id and type = p_type order by event_time limit 1;
  end if;
  insert into public.time_events (company_id, shift_id, employee_id, type, site_id, event_time, source,
                                  validation_status, correction_id, note, created_by)
  values (v_shift.company_id, p_shift_id, p_employee, p_type,
          coalesce(p_site, v_old.site_id, v_shift.current_site_id,
                   (select site_id from public.time_events where shift_id = p_shift_id and site_id is not null order by event_time desc limit 1)),
          p_time, p_source, 'valid', p_correction, p_note, auth.uid())
  returning id into v_new;
  if v_old.id is not null then update public.time_events set superseded_by = v_new where id = v_old.id; end if;
  if p_type = 'clock_in' then update public.shifts set clock_in_at = p_time where id = p_shift_id;
  elsif p_type = 'clock_out' then update public.shifts set status = 'closed', clock_out_at = p_time, outside_area = false where id = p_shift_id;
  end if;
  perform public.audit_company(v_shift.company_id, 'correct_event', 'time_events', v_new::text, to_jsonb(v_old),
                               (select to_jsonb(t) from public.time_events t where id = v_new));
  return v_new;
end $$;

create or replace function public.review_correction(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req public.correction_requests; v_shift uuid;
begin
  select * into v_req from public.correction_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not public.can(v_req.company_id, 'timesheets.approve') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_req.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'already_reviewed'); end if;
  if p_approve then
    if v_req.requested_start is not null then
      if exists (select 1 from public.shifts where employee_id = v_req.employee_id
                   and tstzrange(clock_in_at, coalesce(clock_out_at, now())) && tstzrange(v_req.requested_start, v_req.requested_end)) then
        return jsonb_build_object('ok', false, 'error', 'overlaps_existing_shift');
      end if;
      insert into public.shifts (company_id, employee_id, status, current_site_id, clock_in_at, clock_out_at)
      values (v_req.company_id, v_req.employee_id, 'closed', v_req.site_id, v_req.requested_start, v_req.requested_end)
      returning id into v_shift;
      insert into public.time_events (company_id, shift_id, employee_id, type, site_id, event_time, source, correction_id, note, created_by)
      values (v_req.company_id, v_shift, v_req.employee_id, 'clock_in',  v_req.site_id, v_req.requested_start, 'correction', v_req.id, v_req.reason, auth.uid()),
             (v_req.company_id, v_shift, v_req.employee_id, 'clock_out', v_req.site_id, v_req.requested_end,   'correction', v_req.id, v_req.reason, auth.uid());
    else
      v_shift := v_req.shift_id;
      if v_shift is null then
        select id into v_shift from public.shifts where employee_id = v_req.employee_id and company_id = v_req.company_id
           and public.local_date(v_req.company_id, clock_in_at) = v_req.work_date order by clock_in_at desc limit 1;
      end if;
      if v_shift is null then return jsonb_build_object('ok', false, 'error', 'shift_not_found'); end if;
      begin
        perform public._apply_event_correction(v_shift, v_req.employee_id, v_req.event_type, v_req.requested_time,
                                               'correction', v_req.id, v_req.reason, v_req.site_id);
      exception when raise_exception then
        return jsonb_build_object('ok', false, 'error', sqlerrm);
      end;
    end if;
  end if;
  update public.correction_requests set status = case when p_approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note, shift_id = coalesce(shift_id, v_shift)
   where id = p_id;
  perform public.audit_company(v_req.company_id, case when p_approve then 'approve_correction' else 'reject_correction' end,
    'correction_requests', p_id::text, to_jsonb(v_req), (select to_jsonb(c) from public.correction_requests c where id = p_id));
  perform public.notify(v_req.company_id, v_req.employee_id, 'correction_reviewed',
    case when p_approve then 'Correction approved' else 'Correction rejected' end,
    'Your time correction for ' || v_req.work_date || ' was ' || case when p_approve then 'approved' else 'rejected' end || '.',
    jsonb_build_object('request_id', p_id, 'approved', p_approve, 'work_date', v_req.work_date));
  return jsonb_build_object('ok', true, 'shift_id', v_shift);
end $$;

create or replace function public.admin_close_shift(p_shift_id uuid, p_time timestamptz, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_shift public.shifts; v_last timestamptz;
begin
  select * into v_shift from public.shifts where id = p_shift_id;
  if not found or v_shift.status = 'closed' then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;
  if not public.can(v_shift.company_id, 'timesheets.approve') then raise exception 'forbidden' using errcode = '42501'; end if;
  select max(event_time) into v_last from public.v_effective_events where shift_id = p_shift_id;
  if p_time < v_last or p_time > now() then return jsonb_build_object('ok', false, 'error', 'invalid_time'); end if;
  if coalesce(length(trim(p_note)), 0) < 3 then return jsonb_build_object('ok', false, 'error', 'note_required'); end if;
  perform public._apply_event_correction(p_shift_id, v_shift.employee_id, 'clock_out', p_time, 'manual_admin', null, p_note);
  perform public.notify(v_shift.company_id, v_shift.employee_id, 'shift_closed_by_admin', 'Shift closed by admin',
    'An administrator recorded your clock out. Reason: ' || p_note, jsonb_build_object('shift_id', p_shift_id));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 12. Reports & dashboards
-- ---------------------------------------------------------------------------
create or replace function public.hours_daily(p_company_id uuid, p_from date, p_to date, p_employee uuid default null)
returns table (employee_id uuid, work_date date, site_id uuid, work_minutes numeric, break_paid_minutes numeric,
               break_unpaid_minutes numeric, travel_minutes numeric, pending boolean)
language sql stable security invoker set search_path = public as $$
  with s as (select cs.paid_break_max_minutes as pb, public.company_tz(p_company_id) as tz
             from public.company_settings cs where cs.company_id = p_company_id),
  i as (
    select v.*, (v.started_at at time zone s.tz)::date as d, s.pb from public.v_shift_intervals v, s
    where v.company_id = p_company_id and v.ended_at is not null
      and (p_employee is null or v.employee_id = p_employee)
      and (v.started_at at time zone s.tz)::date between p_from and p_to
  )
  select employee_id, d, coalesce(site_id, target_site_id),
         round(sum(case when kind = 'work' then minutes else 0 end)::numeric, 2),
         round(sum(case when kind = 'break' then least(minutes, pb) else 0 end)::numeric, 2),
         round(sum(case when kind = 'break' then greatest(minutes - pb, 0) else 0 end)::numeric, 2),
         round(sum(case when kind = 'travel' then minutes else 0 end)::numeric, 2),
         bool_or(pending)
  from i group by employee_id, d, coalesce(site_id, target_site_id) order by d, employee_id;
$$;

create or replace function public.dashboard_stats(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text := public.company_tz(p_company_id); v_today date; v_dow int; v_set public.company_settings; r jsonb;
begin
  if not public.can_view(p_company_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_today := (now() at time zone v_tz)::date; v_dow := extract(dow from (now() at time zone v_tz))::int;
  select * into v_set from public.company_settings where company_id = p_company_id;
  with emp as (select m.* from public.memberships m where m.company_id = p_company_id and m.status = 'active'),
  sh as (select * from public.shifts where company_id = p_company_id),
  today_shifts as (select * from sh where (clock_in_at at time zone v_tz)::date = v_today),
  scheduled as (
    select e.user_id, ((v_today + (e.schedule -> v_dow::text ->> 'start')::time) at time zone v_tz) as start_at
    from emp e where e.schedule -> v_dow::text ->> 'start' is not null
  ),
  hrs as (select coalesce(sum(work_minutes + break_paid_minutes), 0) / 60.0 as h
          from public.hours_daily(p_company_id, v_today, v_today))
  select jsonb_build_object(
    'total_employees', (select count(*) from emp),
    'working',   (select count(*) from sh where status = 'working'),
    'on_break',  (select count(*) from sh where status = 'break'),
    'traveling', (select count(*) from sh where status = 'traveling'),
    'outside_area', (select count(*) from sh where status <> 'closed' and outside_area),
    'not_clocked_in', (select count(*) from emp where not exists (select 1 from today_shifts t where t.employee_id = emp.user_id)),
    'late', (select count(*) from scheduled sc where now() > sc.start_at + make_interval(mins => v_set.late_grace_minutes)
              and not exists (select 1 from today_shifts t where t.employee_id = sc.user_id
                              and t.clock_in_at <= sc.start_at + make_interval(mins => v_set.late_grace_minutes))),
    'hours_today', round((select h from hrs)::numeric, 2),
    'active_sites', (select count(*) from public.work_sites where company_id = p_company_id and active and deleted_at is null
                     and (start_date is null or start_date <= v_today) and (end_date is null or end_date >= v_today)),
    'sites_in_use', (select count(distinct current_site_id) from sh where status <> 'closed'),
    'pending_corrections', (select count(*) from public.correction_requests where company_id = p_company_id and status = 'pending'),
    'pending_events', (select count(*) from public.time_events where company_id = p_company_id and validation_status = 'pending'),
    'unread_alerts', (select count(*) from public.notifications where company_id = p_company_id and recipient_id is null
                      and read_at is null and created_at > now() - interval '24 hours'),
    'server_time', now()
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- 13. Self service
-- ---------------------------------------------------------------------------
create or replace function public.request_password_reset(p_company_code text, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare v_mem public.memberships; v_name text; v_company uuid;
begin
  select id into v_company from public.companies where code = upper(trim(p_company_code));
  if v_company is null then return; end if;
  select * into v_mem from public.memberships where company_id = v_company and username = lower(trim(p_username));
  if found then
    select full_name into v_name from public.profiles where id = v_mem.user_id;
    perform public.notify(v_company, null, 'password_reset_request', 'Password reset requested',
      v_name || ' (' || v_mem.username || ') asked for a password reset.',
      jsonb_build_object('employee_id', v_mem.user_id, 'employee_name', v_name),
      'pwreset:' || v_mem.user_id || ':' || to_char(now(), 'YYYYMMDDHH24'));
  end if;
end $$;

-- Company owners/admins change roles and permissions (never above their own level)
create or replace function public.set_member_role(p_membership uuid, p_role public.member_role, p_permissions jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_m public.memberships; v_me public.member_role;
begin
  select * into v_m from public.memberships where id = p_membership for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v_me := public.my_role(v_m.company_id);
  if v_me not in ('owner', 'admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_m.user_id = auth.uid() then return jsonb_build_object('ok', false, 'error', 'cannot_change_own_role'); end if;
  if v_m.role = 'owner' and v_me <> 'owner' then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_role = 'owner' and v_me <> 'owner' then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  update public.memberships set role = p_role, permissions = coalesce(p_permissions, permissions) where id = p_membership;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 14. ONOOBI Super Admin
-- ---------------------------------------------------------------------------
create or replace function public.platform_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'companies_total', (select count(*) from public.companies),
    'companies_active', (select count(*) from public.companies where status = 'active'),
    'companies_trial', (select count(*) from public.companies where status = 'trial'),
    'companies_pending', (select count(*) from public.companies where status = 'pending'),
    'companies_suspended', (select count(*) from public.companies where status = 'suspended'),
    'employees_total', (select count(*) from public.memberships),
    'users_active_7d', (select count(distinct employee_id) from public.shifts where clock_in_at > now() - interval '7 days'),
    'shifts_open', (select count(*) from public.shifts where status <> 'closed'),
    'mrr_cents', (select coalesce(sum(case when c.billing_cycle = 'yearly' then p.price_yearly_cents / 12 else p.price_monthly_cents end), 0)
                  from public.companies c join public.plans p on p.id = c.plan_id
                  where c.status = 'active' and c.subscription_status = 'active'),
    'new_companies_30d', (select count(*) from public.companies where created_at > now() - interval '30 days'),
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o),
    'growth', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'companies', n) order by m), '[]'::jsonb) from (
                 select to_char(date_trunc('month', created_at), 'YYYY-MM') m, count(*) n from public.companies
                 where created_at > now() - interval '12 months' group by 1) g),
    'server_time', now()
  ) into r;
  return r;
end $$;

create or replace function public.platform_set_company_status(p_company uuid, p_status public.company_status, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c public.companies; v_trial int;
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_c from public.companies where id = p_company for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select coalesce(p.trial_days, ps.default_trial_days) into v_trial
    from public.platform_settings ps left join public.plans p on p.id = v_c.plan_id where ps.id = 1;
  update public.companies set status = p_status, status_reason = p_reason,
         approved_at = case when p_status in ('trial', 'active') and approved_at is null then now() else approved_at end,
         approved_by = case when p_status in ('trial', 'active') and approved_at is null then auth.uid() else approved_by end,
         trial_ends_at = case when p_status = 'trial' and trial_ends_at is null then now() + make_interval(days => v_trial) else trial_ends_at end
   where id = p_company;
  insert into public.company_settings (company_id) values (p_company) on conflict do nothing;
  perform public.notify(p_company, null, 'company_status', 'Company status changed',
    'Your company status is now ' || p_status || coalesce('. ' || p_reason, '.'), jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.platform_set_company_plan(p_company uuid, p_plan uuid, p_trial_days int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.companies set plan_id = p_plan,
         trial_ends_at = case when p_trial_days is not null then now() + make_interval(days => p_trial_days) else trial_ends_at end
   where id = p_company;
  return jsonb_build_object('ok', true);
end $$;

-- Support access: justified, limited in time, audited, and visible to the company
create or replace function public.start_support_session(p_company uuid, p_reason text, p_minutes int default 60)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then return jsonb_build_object('ok', false, 'error', 'reason_required'); end if;
  insert into public.support_sessions (company_id, admin_id, reason, expires_at)
  values (p_company, auth.uid(), trim(p_reason), now() + make_interval(mins => least(greatest(p_minutes, 5), 240)))
  returning id into v_id;
  perform public.audit_company(p_company, 'support_access_started', 'support_sessions', v_id::text, null,
                               jsonb_build_object('reason', p_reason, 'minutes', p_minutes));
  perform public.notify(p_company, null, 'support_access', 'ONOOBI support access',
    'ONOOBI support opened read-only access to your company for ' || p_minutes || ' minutes. Reason: ' || p_reason,
    jsonb_build_object('session_id', v_id));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.end_support_session(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.support_sessions set ended_at = now() where id = p_id and admin_id = auth.uid() and ended_at is null;
end $$;

-- Used by the register-company Edge Function (service role only)
create or replace function public.create_company(p jsonb, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_mode text; v_trial int; v_status public.company_status; v_id uuid; v_code text; v_plan uuid;
begin
  select company_approval_mode, default_trial_days into v_mode, v_trial from public.platform_settings where id = 1;
  v_status := case when v_mode = 'auto' then 'trial' else 'pending' end;
  v_plan := coalesce((select id from public.plans where code = p ->> 'plan_code' and active), (select id from public.plans where code = 'starter'));
  v_code := public.generate_company_code(p ->> 'trade_name');
  insert into public.companies (code, trade_name, legal_name, owner_name, admin_contact_name, email, phone, address, city, state,
                                zip_code, country, website, industry, industry_other, employee_estimate, ein, license_number,
                                insurance_info, language, timezone, currency, payment_preference, billing_info, status, plan_id,
                                trial_ends_at, created_by, branding, approved_at)
  values (v_code, trim(p ->> 'trade_name'), p ->> 'legal_name', p ->> 'owner_name', p ->> 'admin_contact_name', lower(p ->> 'email'),
          p ->> 'phone', p ->> 'address', p ->> 'city', p ->> 'state', p ->> 'zip_code', coalesce(p ->> 'country', 'US'),
          p ->> 'website', p ->> 'industry', p ->> 'industry_other', nullif(p ->> 'employee_estimate', '')::int, p ->> 'ein',
          p ->> 'license_number', p ->> 'insurance_info', coalesce(p ->> 'language', 'en'),
          coalesce(p ->> 'timezone', 'America/New_York'), coalesce(p ->> 'currency', 'USD'), p ->> 'payment_preference',
          coalesce(p -> 'billing_info', '{}'::jsonb), v_status, v_plan,
          case when v_status = 'trial' then now() + make_interval(days => v_trial) end, p_owner,
          jsonb_build_object('display_name', trim(p ->> 'trade_name'), 'theme', 'system', 'button_style', 'rounded'),
          case when v_status = 'trial' then now() end)
  returning id into v_id;
  insert into public.company_settings (company_id) values (v_id);
  insert into public.memberships (company_id, user_id, role, username, job_title, created_by)
  values (v_id, p_owner, 'owner', coalesce(nullif(lower(p ->> 'owner_username'), ''), 'owner'), 'Owner', p_owner);
  perform public.notify(null, null, 'company_registered', 'New company registered',
    trim(p ->> 'trade_name') || ' (' || v_code || ') registered' || case when v_status = 'pending' then ' and is waiting for approval.' else '.' end,
    jsonb_build_object('company_id', v_id, 'code', v_code));
  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code, 'status', v_status);
end $$;

-- Sessions of a user are revoked by deleting them (service role only, used by admin-users)
create or replace function public.revoke_user_sessions(p_user uuid) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  delete from auth.sessions where user_id = p_user;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 15. Monitoring (per company settings and time zone)
-- ---------------------------------------------------------------------------
create or replace function public.run_monitoring_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; r record; v_tz text; v_today date; v_dow int;
        v_late int := 0; v_forgot int := 0; v_limit int := 0; v_gps int := 0;
begin
  for c in select co.id, co.timezone, s.* from public.companies co join public.company_settings s on s.company_id = co.id
           where co.status in ('trial', 'active') loop
    v_tz := c.timezone; v_today := (now() at time zone v_tz)::date; v_dow := extract(dow from (now() at time zone v_tz))::int;

    for r in
      select m.user_id, p.full_name, ((v_today + (m.schedule -> v_dow::text ->> 'start')::time) at time zone v_tz) as start_at
      from public.memberships m join public.profiles p on p.id = m.user_id
      where m.company_id = c.id and m.status = 'active' and m.schedule -> v_dow::text ->> 'start' is not null
        and exists (select 1 from public.site_assignments sa join public.work_sites w on w.id = sa.site_id
                    where sa.employee_id = m.user_id and w.company_id = c.id and w.active and w.deleted_at is null
                      and (w.start_date is null or w.start_date <= v_today) and (w.end_date is null or w.end_date >= v_today))
    loop
      if now() > r.start_at + make_interval(mins => c.late_grace_minutes) and now() < r.start_at + interval '4 hours'
         and not exists (select 1 from public.shifts s where s.employee_id = r.user_id and s.company_id = c.id
                         and (s.clock_in_at at time zone v_tz)::date = v_today) then
        perform public.notify(c.id, null, 'late', 'Employee late',
          r.full_name || ' has not clocked in (scheduled ' || to_char(r.start_at at time zone v_tz, 'HH12:MI AM') || ').',
          jsonb_build_object('employee_id', r.user_id, 'employee_name', r.full_name), 'late:' || c.id || ':' || r.user_id || ':' || v_today);
        perform public.notify(c.id, r.user_id, 'late_self', 'You have not clocked in',
          'Your shift started at ' || to_char(r.start_at at time zone v_tz, 'HH12:MI AM') || '.', '{}'::jsonb,
          'lateself:' || c.id || ':' || r.user_id || ':' || v_today);
        v_late := v_late + 1;
      end if;
    end loop;

    for r in
      select s.id, s.employee_id, p.full_name,
             (((s.clock_in_at at time zone v_tz)::date
               + (m.schedule -> extract(dow from s.clock_in_at at time zone v_tz)::int::text ->> 'end')::time) at time zone v_tz) as end_at
      from public.shifts s join public.profiles p on p.id = s.employee_id
      join public.memberships m on m.company_id = s.company_id and m.user_id = s.employee_id
      where s.company_id = c.id and s.status <> 'closed' and not s.forgot_notified
    loop
      if r.end_at is not null and now() > r.end_at + make_interval(mins => c.forgot_clockout_minutes) then
        update public.shifts set forgot_notified = true where id = r.id;
        perform public.notify(c.id, null, 'forgot_clock_out', 'Forgot to clock out?', r.full_name || ' is still clocked in after the scheduled end.',
          jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
        perform public.notify(c.id, r.employee_id, 'forgot_clock_out_self', 'Still clocked in',
          'Your scheduled shift has ended. Remember to CLOCK OUT.', jsonb_build_object('shift_id', r.id));
        v_forgot := v_forgot + 1;
      end if;
    end loop;

    for r in
      select s.id, s.employee_id, p.full_name from public.shifts s join public.profiles p on p.id = s.employee_id
      where s.company_id = c.id and s.status <> 'closed' and not s.limit_notified
        and now() - s.clock_in_at > make_interval(secs => (c.max_shift_hours * 3600)::int)
    loop
      update public.shifts set limit_notified = true where id = r.id;
      perform public.notify(c.id, null, 'shift_limit', 'Shift limit exceeded',
        r.full_name || ' has been clocked in for more than ' || c.max_shift_hours || ' hours.',
        jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
      v_limit := v_limit + 1;
    end loop;

    for r in
      select s.id, s.employee_id, p.full_name from public.shifts s join public.profiles p on p.id = s.employee_id
      where s.company_id = c.id and s.status in ('working', 'traveling') and not s.gps_lost_notified
        and coalesce(s.last_seen_at, s.clock_in_at) < now() - make_interval(mins => c.gps_lost_minutes)
    loop
      update public.shifts set gps_lost_notified = true where id = r.id;
      perform public.notify(c.id, null, 'gps_lost', 'GPS unavailable',
        'No location received from ' || r.full_name || ' for ' || c.gps_lost_minutes || ' minutes.',
        jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
      v_gps := v_gps + 1;
    end loop;
  end loop;
  return jsonb_build_object('late', v_late, 'forgot', v_forgot, 'limit', v_limit, 'gps_lost', v_gps);
end $$;

create or replace function public.purge_old_locations() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.location_pings lp using public.company_settings s
   where s.company_id = lp.company_id and lp.recorded_at < now() - make_interval(days => s.location_retention_days);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.platform_companies()
returns table (id uuid, code text, trade_name text, legal_name text, status public.company_status, status_reason text,
               plan_id uuid, plan_name text, employees bigint, owner_name text, email text, phone text, industry text,
               city text, state text, created_at timestamptz, trial_ends_at timestamptz, subscription_status text)
language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.trade_name, c.legal_name, c.status, c.status_reason, c.plan_id, p.name,
         (select count(*) from public.memberships m where m.company_id = c.id),
         c.owner_name, c.email, c.phone, c.industry, c.city, c.state, c.created_at, c.trial_ends_at, c.subscription_status
  from public.companies c left join public.plans p on p.id = c.plan_id
  where public.is_platform_admin()
  order by c.created_at desc;
$$;

-- old single-company helper no longer used
drop function if exists public.is_admin();

-- ---------------------------------------------------------------------------
-- 16. Row Level Security
-- ---------------------------------------------------------------------------
alter table public.platform_admins   enable row level security;
alter table public.platform_settings enable row level security;
alter table public.plans             enable row level security;
alter table public.companies         enable row level security;
alter table public.memberships       enable row level security;
alter table public.support_sessions  enable row level security;

create policy pa_read on public.platform_admins for select to authenticated using (user_id = auth.uid() or public.is_platform_admin());

create policy ps_read   on public.platform_settings for select to anon, authenticated using (true);
create policy ps_update on public.platform_settings for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy plans_read  on public.plans for select to anon, authenticated using (active or public.is_platform_admin());
create policy plans_write on public.plans for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy companies_read on public.companies for select to authenticated
  using (public.is_member(id) or public.is_platform_admin()
         or exists (select 1 from public.memberships m where m.company_id = companies.id and m.user_id = auth.uid()));
create policy companies_update on public.companies for update to authenticated
  using (public.can(id, 'branding.manage') or public.can(id, 'settings.manage'))
  with check (public.can(id, 'branding.manage') or public.can(id, 'settings.manage'));
-- companies may edit their profile and branding, never status/plan/code/billing ids
revoke update on public.companies from authenticated, anon;
grant update (trade_name, legal_name, owner_name, admin_contact_name, email, phone, address, city, state, zip_code, country,
              website, industry, industry_other, employee_estimate, ein, license_number, insurance_info, language, timezone,
              currency, payment_preference, billing_info, branding, billing_cycle) on public.companies to authenticated;

create policy members_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.can_view(company_id));
create policy members_update on public.memberships for update to authenticated
  using (public.can(company_id, 'employees.manage') and user_id <> auth.uid())
  with check (public.can(company_id, 'employees.manage') and user_id <> auth.uid());
revoke update on public.memberships from authenticated, anon;
grant update (employee_number, job_title, department, specialty, hire_date, employment_type, hourly_rate, supervisor_id,
              team_id, schedule, custom_fields) on public.memberships to authenticated;

create policy support_read on public.support_sessions for select to authenticated
  using (public.is_platform_admin() or public.can(company_id, 'settings.manage'));

create policy settings_read   on public.company_settings for select to authenticated using (public.is_member(company_id) or public.has_support_access(company_id));
create policy settings_update on public.company_settings for update to authenticated
  using (public.can(company_id, 'settings.manage')) with check (public.can(company_id, 'settings.manage'));

create policy teams_read  on public.teams for select to authenticated using (public.is_member(company_id) or public.has_support_access(company_id));
create policy teams_write on public.teams for all to authenticated
  using (public.can(company_id, 'employees.manage')) with check (public.can(company_id, 'employees.manage'));

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.staff_can_see_user(id) or public.is_platform_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id <> auth.uid() and exists (select 1 from public.memberships m where m.user_id = profiles.id and public.can(m.company_id, 'employees.manage')))
  with check (id <> auth.uid() and exists (select 1 from public.memberships m where m.user_id = profiles.id and public.can(m.company_id, 'employees.manage')));
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, avatar_path) on public.profiles to authenticated;

create policy sites_read on public.work_sites for select to authenticated
  using (public.can_view(company_id)
         or (public.is_member(company_id) and exists (select 1 from public.site_assignments sa where sa.site_id = work_sites.id and sa.employee_id = auth.uid())));
create policy sites_insert on public.work_sites for insert to authenticated with check (public.can(company_id, 'sites.manage') and public.company_writable(company_id));
create policy sites_update on public.work_sites for update to authenticated using (public.can(company_id, 'sites.manage')) with check (public.can(company_id, 'sites.manage'));
create policy sites_delete on public.work_sites for delete to authenticated using (public.can(company_id, 'sites.manage'));

create policy assign_read on public.site_assignments for select to authenticated using (employee_id = auth.uid() or public.can_view(company_id));
create policy assign_insert on public.site_assignments for insert to authenticated
  with check (public.can((select w.company_id from public.work_sites w where w.id = site_id), 'sites.manage')
              or public.can((select w.company_id from public.work_sites w where w.id = site_id), 'employees.manage'));
create policy assign_delete on public.site_assignments for delete to authenticated
  using (public.can(company_id, 'sites.manage') or public.can(company_id, 'employees.manage'));

create policy shifts_read on public.shifts for select to authenticated using (employee_id = auth.uid() or public.can_view(company_id));
create policy events_read on public.time_events for select to authenticated using (employee_id = auth.uid() or public.can_view(company_id));
create policy pings_read  on public.location_pings for select to authenticated using (employee_id = auth.uid() or public.can_view(company_id, 'map.view'));

create policy corr_read   on public.correction_requests for select to authenticated using (employee_id = auth.uid() or public.can_view(company_id));
create policy corr_insert on public.correction_requests for insert to authenticated
  with check (public.is_member(company_id) and (employee_id = auth.uid() or public.can(company_id, 'timesheets.approve')));

create policy notif_read on public.notifications for select to authenticated
  using (recipient_id = auth.uid()
         or (recipient_id is null and company_id is not null and public.my_role(company_id) in ('owner', 'admin', 'manager'))
         or (recipient_id is null and company_id is null and public.is_platform_admin()));
create policy notif_mark_read on public.notifications for update to authenticated
  using (recipient_id = auth.uid()
         or (recipient_id is null and company_id is not null and public.my_role(company_id) in ('owner', 'admin', 'manager'))
         or (recipient_id is null and company_id is null and public.is_platform_admin()))
  with check (true);
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy audit_read on public.audit_log for select to authenticated
  using ((company_id is not null and public.my_role(company_id) in ('owner', 'admin')) or public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- 17. Function privileges
-- ---------------------------------------------------------------------------
revoke execute on function public._apply_event_correction(uuid, uuid, public.event_type, timestamptz, public.event_source, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.notify(uuid, uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.audit(text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.audit_company(uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.run_monitoring_checks() from public, anon, authenticated;
revoke execute on function public.purge_old_locations() from public, anon, authenticated;
revoke execute on function public.create_company(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
revoke execute on function public.generate_company_code(text) from public, anon, authenticated;
revoke execute on function public.clock_event(uuid, public.event_type, uuid, double precision, double precision, double precision, boolean, uuid, timestamptz, boolean, text) from public, anon;
revoke execute on function public.report_locations(jsonb) from public, anon;
grant  execute on function public.request_password_reset(text, text) to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.create_company(jsonb, uuid) to service_role;
    grant execute on function public.revoke_user_sessions(uuid) to service_role;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 18. Storage: every object lives under "<company_id>/..."
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('branding', 'branding', true) on conflict (id) do nothing;
    execute $p$create policy "tenant read avatars and site photos" on storage.objects for select to authenticated
      using (bucket_id in ('avatars', 'site-photos') and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "tenant write avatars and site photos" on storage.objects for all to authenticated
      using (bucket_id in ('avatars', 'site-photos') and (public.can(((storage.foldername(name))[1])::uuid, 'employees.manage')
                                                       or public.can(((storage.foldername(name))[1])::uuid, 'sites.manage')))
      with check (bucket_id in ('avatars', 'site-photos') and (public.can(((storage.foldername(name))[1])::uuid, 'employees.manage')
                                                            or public.can(((storage.foldername(name))[1])::uuid, 'sites.manage')))$p$;
    execute $p$create policy "tenant branding write" on storage.objects for all to authenticated
      using (bucket_id = 'branding' and public.can(((storage.foldername(name))[1])::uuid, 'branding.manage'))
      with check (bucket_id = 'branding' and public.can(((storage.foldername(name))[1])::uuid, 'branding.manage'))$p$;
    execute $p$create policy "tenant selfies insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'selfies' and (storage.foldername(name))[2] = auth.uid()::text
                  and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "tenant selfies read" on storage.objects for select to authenticated
      using (bucket_id = 'selfies' and ((storage.foldername(name))[2] = auth.uid()::text
                                        or public.can_view(((storage.foldername(name))[1])::uuid)))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 19. Realtime
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.memberships, public.companies;
  end if;
end $$;
