-- StateWide Clock — schema
-- All timestamps are stored as timestamptz (UTC). Business-day logic uses
-- company_settings.timezone (default America/New_York).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role         as enum ('admin', 'employee');
create type public.shift_status      as enum ('working', 'break', 'traveling', 'closed');
create type public.event_type        as enum ('clock_in', 'start_break', 'end_break', 'site_depart', 'site_arrive', 'clock_out');
create type public.validation_status as enum ('valid', 'pending', 'rejected');
create type public.event_source      as enum ('app', 'offline_sync', 'correction', 'manual_admin');
create type public.request_status    as enum ('pending', 'approved', 'rejected');
create type public.travel_pay_mode   as enum ('paid', 'unpaid');

-- ---------------------------------------------------------------------------
-- Company settings (single row, id = 1)
-- ---------------------------------------------------------------------------
create table public.company_settings (
  id                        int primary key default 1 check (id = 1),
  company_name              text not null default 'StateWide',
  timezone                  text not null default 'America/New_York',
  week_start_dow            int  not null default 0 check (week_start_dow between 0 and 6), -- 0 = Sunday
  ot_weekly_threshold_h     numeric(5,2) not null default 40,
  ot_daily_threshold_h      numeric(5,2),               -- null = no daily OT (federal FLSA)
  ot_multiplier             numeric(4,2) not null default 1.5,
  paid_break_max_minutes    int  not null default 20,   -- breaks up to N min are paid (FLSA short-break rule)
  travel_pay_mode           public.travel_pay_mode not null default 'paid',
  max_gps_accuracy_m        int  not null default 50,
  block_mocked_location     boolean not null default true,
  require_selfie            boolean not null default false,
  late_grace_minutes        int  not null default 5,
  max_shift_hours           numeric(4,1) not null default 12,
  forgot_clockout_minutes   int  not null default 60,   -- after scheduled end
  location_ping_seconds     int  not null default 60,
  gps_lost_minutes          int  not null default 10,
  offline_max_age_hours     int  not null default 72,
  data_retention_days       int  not null default 1095, -- location pings retention (3 years for time records is kept forever)
  location_retention_days   int  not null default 90,
  updated_at                timestamptz not null default now()
);
insert into public.company_settings (id) values (1);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  created_at  timestamptz not null default now()
);

create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  role             public.user_role not null default 'employee',
  full_name        text not null,
  username         text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  employee_number  text unique,
  phone            text,
  job_title        text,
  team_id          uuid references public.teams(id) on delete set null,
  hourly_rate      numeric(8,2) not null default 0 check (hourly_rate >= 0),
  -- schedule: {"0":null,"1":{"start":"07:00","end":"16:00"},...} keyed by day-of-week (0 = Sunday)
  schedule         jsonb not null default '{}'::jsonb,
  avatar_path      text,
  active           boolean not null default true,
  blocked          boolean not null default false,
  language         text not null default 'en' check (language in ('en','pt','es')),
  push_token       text,
  must_change_password boolean not null default true,
  privacy_ack_at   timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index on public.profiles (team_id);

-- ---------------------------------------------------------------------------
-- Work sites
-- ---------------------------------------------------------------------------
create table public.work_sites (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,                 -- "Revere — House 01"
  project_code     text,                          -- job / project number
  house_number     text,
  street           text,
  city             text,
  state            text,
  zip_code         text,
  latitude         double precision not null check (latitude between -90 and 90),
  longitude        double precision not null check (longitude between -180 and 180),
  radius_m         int not null default 100 check (radius_m between 10 and 5000),
  photo_path       text,
  instructions     text,
  start_date       date,
  end_date         date,
  scheduled_start  time,
  scheduled_end    time,
  active           boolean not null default true,
  deleted_at       timestamptz,
  created_by       uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.site_assignments (
  site_id      uuid not null references public.work_sites(id) on delete cascade,
  employee_id  uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (site_id, employee_id)
);
create index on public.site_assignments (employee_id);

-- ---------------------------------------------------------------------------
-- Shifts & events (events are the source of truth; shifts cache live state)
-- ---------------------------------------------------------------------------
create table public.shifts (
  id                 uuid primary key default gen_random_uuid(),
  employee_id        uuid not null references public.profiles(id) on delete restrict,
  status             public.shift_status not null default 'working',
  current_site_id    uuid references public.work_sites(id),
  clock_in_at        timestamptz not null,
  clock_out_at       timestamptz,
  has_pending        boolean not null default false,
  last_lat           double precision,
  last_lng           double precision,
  last_accuracy_m    double precision,
  last_seen_at       timestamptz,
  outside_area       boolean not null default false,
  gps_lost_notified  boolean not null default false,
  limit_notified     boolean not null default false,
  forgot_notified    boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
-- At most one open shift per employee (protects against duplicates / races)
create unique index shifts_one_open_per_employee on public.shifts (employee_id) where status <> 'closed';
create index on public.shifts (employee_id, clock_in_at desc);
create index on public.shifts (status);

create table public.time_events (
  id                 uuid primary key default gen_random_uuid(),
  shift_id           uuid not null references public.shifts(id) on delete restrict,
  employee_id        uuid not null references public.profiles(id) on delete restrict,
  type               public.event_type not null,
  site_id            uuid references public.work_sites(id),
  target_site_id     uuid references public.work_sites(id), -- destination for site_depart
  event_time         timestamptz not null,               -- effective time used for pay
  server_received_at timestamptz not null default now(), -- official server clock
  client_time        timestamptz,                        -- device clock (informational)
  latitude           double precision,
  longitude          double precision,
  accuracy_m         double precision,
  distance_m         double precision,
  is_mocked          boolean not null default false,
  source             public.event_source not null default 'app',
  validation_status  public.validation_status not null default 'valid',
  client_uuid        uuid unique,                        -- idempotency key from the device
  selfie_path        text,
  superseded_by      uuid references public.time_events(id),
  correction_id      uuid,
  note               text,
  created_by         uuid references public.profiles(id),
  created_at         timestamptz not null default now()
);
create index on public.time_events (shift_id, event_time);
create index on public.time_events (employee_id, event_time);
create index on public.time_events (validation_status) where validation_status = 'pending';

create table public.location_pings (
  id           bigint generated always as identity primary key,
  shift_id     uuid not null references public.shifts(id) on delete cascade,
  employee_id  uuid not null references public.profiles(id) on delete cascade,
  latitude     double precision not null,
  longitude    double precision not null,
  accuracy_m   double precision,
  is_mocked    boolean not null default false,
  inside_area  boolean,
  distance_m   double precision,
  speed_flag   boolean not null default false, -- physically implausible jump
  recorded_at  timestamptz not null,
  received_at  timestamptz not null default now()
);
create index on public.location_pings (shift_id, recorded_at);

-- ---------------------------------------------------------------------------
-- Corrections, notifications, audit
-- ---------------------------------------------------------------------------
create table public.correction_requests (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.profiles(id) on delete cascade,
  shift_id        uuid references public.shifts(id),
  work_date       date not null,
  event_type      public.event_type,         -- for a single missing/incorrect punch
  requested_time  timestamptz,               -- correct time for event_type
  requested_start timestamptz,               -- for a fully missing shift
  requested_end   timestamptz,
  site_id         uuid references public.work_sites(id),
  reason          text not null check (length(reason) between 3 and 500),
  notes           text,
  status          public.request_status not null default 'pending',
  reviewed_by     uuid references public.profiles(id),
  reviewed_at     timestamptz,
  review_note     text,
  created_at      timestamptz not null default now(),
  check (
    (event_type is not null and requested_time is not null)
    or (requested_start is not null and requested_end is not null and requested_end > requested_start)
  )
);
create index on public.correction_requests (status, created_at desc);

create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  recipient_id  uuid references public.profiles(id) on delete cascade, -- null = all admins
  type          text not null,
  title         text not null,
  body          text not null,
  data          jsonb not null default '{}'::jsonb,
  dedupe_key    text unique,
  read_at       timestamptz,
  pushed_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index on public.notifications (recipient_id, created_at desc);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  entity      text not null,
  entity_id   text,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index on public.audit_log (entity, entity_id);
create index on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger trg_profiles_touch  before update on public.profiles         for each row execute function public.touch_updated_at();
create trigger trg_sites_touch     before update on public.work_sites       for each row execute function public.touch_updated_at();
create trigger trg_shifts_touch    before update on public.shifts           for each row execute function public.touch_updated_at();
create trigger trg_settings_touch  before update on public.company_settings for each row execute function public.touch_updated_at();
