-- StateWide Clock — business logic (all rule enforcement happens here, on the server)

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and active and not blocked);
$$;

create or replace function public.haversine_m(lat1 double precision, lon1 double precision,
                                              lat2 double precision, lon2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371008.8 * asin(sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)));
$$;

create or replace function public.company_tz() returns text
language sql stable security definer set search_path = public as $$
  select timezone from public.company_settings where id = 1;
$$;

create or replace function public.local_date(ts timestamptz) returns date
language sql stable as $$ select (ts at time zone public.company_tz())::date; $$;

-- Insert a notification (recipient null = every admin). Duplicate dedupe keys are ignored.
create or replace function public.notify(p_recipient uuid, p_type text, p_title text, p_body text,
                                         p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (recipient_id, type, title, body, data, dedupe_key)
  values (p_recipient, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb), p_dedupe)
  on conflict (dedupe_key) do nothing;
end $$;

create or replace function public.audit(p_action text, p_entity text, p_entity_id text,
                                        p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after);
$$;

-- Effective events (original rows are never edited; corrections supersede them)
create or replace view public.v_effective_events with (security_invoker = true) as
  select * from public.time_events
  where superseded_by is null and validation_status <> 'rejected';

-- Work / break / travel intervals derived from events
create or replace view public.v_shift_intervals with (security_invoker = true) as
with ev as (
  select e.*,
         lead(e.event_time) over (partition by e.shift_id order by e.event_time, e.created_at) as next_time
  from public.v_effective_events e
)
select ev.shift_id,
       ev.employee_id,
       case ev.type when 'start_break' then 'break'
                    when 'site_depart' then 'travel'
                    else 'work' end                         as kind,
       ev.site_id,
       ev.target_site_id,
       ev.event_time                                         as started_at,
       coalesce(ev.next_time, case when s.status <> 'closed' then now() end) as ended_at,
       extract(epoch from coalesce(ev.next_time, case when s.status <> 'closed' then now() end) - ev.event_time) / 60.0
                                                             as minutes,
       ev.validation_status = 'pending'                      as pending
from ev
join public.shifts s on s.id = ev.shift_id
where ev.type <> 'clock_out';

-- ---------------------------------------------------------------------------
-- clock_event: CLOCK IN / START BREAK / END BREAK / CHANGE SITE / CLOCK OUT
-- Returns {ok:true,...} or {ok:false,error:<code>,...}. Nothing is written on error.
-- ---------------------------------------------------------------------------
create or replace function public.clock_event(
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
  v_uid      uuid := auth.uid();
  v_prof     public.profiles;
  v_set      public.company_settings;
  v_site     public.work_sites;
  v_shift    public.shifts;
  v_dup      public.time_events;
  v_now      timestamptz := now();
  v_time     timestamptz;
  v_dist     double precision;
  v_status   public.validation_status := 'valid';
  v_source   public.event_source := 'app';
  v_site_for_event uuid;
  v_target   uuid;
  v_new_status public.shift_status;
  v_last     timestamptz;
  v_event_id uuid;
  v_geo_site uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found or v_prof.role <> 'employee' then
    return jsonb_build_object('ok', false, 'error', 'not_employee');
  end if;
  if not v_prof.active or v_prof.blocked then
    return jsonb_build_object('ok', false, 'error', 'account_disabled');
  end if;

  -- Idempotency: the same device record is never stored twice
  if p_client_uuid is not null then
    select * into v_dup from public.time_events where client_uuid = p_client_uuid;
    if found then
      return jsonb_build_object('ok', true, 'duplicate', true, 'event_id', v_dup.id, 'shift_id', v_dup.shift_id);
    end if;
  end if;

  select * into v_set from public.company_settings where id = 1;

  -- Official time comes from the server. Offline records keep the device time but stay pending.
  if p_offline then
    if p_client_time is null then
      return jsonb_build_object('ok', false, 'error', 'client_time_required');
    end if;
    if p_client_time > v_now + interval '2 minutes' then
      return jsonb_build_object('ok', false, 'error', 'client_time_in_future');
    end if;
    if p_client_time < v_now - make_interval(hours => v_set.offline_max_age_hours) then
      return jsonb_build_object('ok', false, 'error', 'offline_record_too_old');
    end if;
    v_time   := least(p_client_time, v_now);
    v_status := 'pending';
    v_source := 'offline_sync';
  else
    v_time := v_now;
  end if;

  -- GPS integrity
  if p_is_mocked and v_set.block_mocked_location then
    perform public.notify(null, 'mock_location', 'Simulated GPS detected',
      v_prof.full_name || ' tried to clock with a simulated location.',
      jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name),
      'mock:' || v_uid || ':' || to_char(v_now, 'YYYYMMDDHH24'));
    return jsonb_build_object('ok', false, 'error', 'mocked_location');
  end if;

  -- Selfie (optional, configurable)
  if v_set.require_selfie and p_type in ('clock_in', 'clock_out') then
    if p_selfie_path is null then
      return jsonb_build_object('ok', false, 'error', 'selfie_required');
    end if;
  end if;
  if p_selfie_path is not null and p_selfie_path not like v_uid::text || '/%' then
    return jsonb_build_object('ok', false, 'error', 'invalid_selfie_path');
  end if;

  -- Current open shift (row-locked to serialize concurrent taps)
  select * into v_shift from public.shifts
   where employee_id = v_uid and status <> 'closed' for update;

  -- State machine
  if p_type = 'clock_in' then
    if found then return jsonb_build_object('ok', false, 'error', 'already_clocked_in'); end if;
    v_geo_site := p_site_id; v_new_status := 'working';
  else
    if not found then return jsonb_build_object('ok', false, 'error', 'not_clocked_in'); end if;
    if p_type = 'start_break' and v_shift.status <> 'working'   then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'end_break'   and v_shift.status <> 'break'     then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'site_depart' and v_shift.status <> 'working'   then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    if p_type = 'site_arrive' and v_shift.status <> 'traveling' then return jsonb_build_object('ok', false, 'error', 'invalid_state', 'status', v_shift.status); end if;
    v_new_status := case p_type when 'start_break' then 'break'
                                when 'end_break'   then 'working'
                                when 'site_depart' then 'traveling'
                                when 'site_arrive' then 'working'
                                else 'closed' end;
    if p_type = 'site_arrive' then v_geo_site := p_site_id; end if;

    -- Events must be chronological inside a shift
    select max(event_time) into v_last from public.v_effective_events where shift_id = v_shift.id;
    if v_last is not null and v_time < v_last then
      if p_offline then
        return jsonb_build_object('ok', false, 'error', 'out_of_order');
      end if;
      v_time := v_last; -- server clock skew safety; never earlier than the previous event
    end if;
  end if;

  -- Geofence: required to start the day and to arrive at a new site
  if p_type in ('clock_in', 'site_arrive') then
    if v_geo_site is null then
      return jsonb_build_object('ok', false, 'error', 'site_required');
    end if;
    select * into v_site from public.work_sites where id = v_geo_site and deleted_at is null;
    if not found or not v_site.active then
      return jsonb_build_object('ok', false, 'error', 'site_inactive');
    end if;
    if not exists (select 1 from public.site_assignments where site_id = v_site.id and employee_id = v_uid) then
      return jsonb_build_object('ok', false, 'error', 'site_not_authorized');
    end if;
    if (v_site.start_date is not null and public.local_date(v_time) < v_site.start_date)
       or (v_site.end_date is not null and public.local_date(v_time) > v_site.end_date) then
      return jsonb_build_object('ok', false, 'error', 'site_out_of_period');
    end if;
    if p_lat is null or p_lng is null then
      return jsonb_build_object('ok', false, 'error', 'location_required');
    end if;
    if p_accuracy is null or p_accuracy > v_set.max_gps_accuracy_m then
      return jsonb_build_object('ok', false, 'error', 'gps_inaccurate',
                                'accuracy_m', round(coalesce(p_accuracy, -1)::numeric, 0),
                                'max_accuracy_m', v_set.max_gps_accuracy_m);
    end if;
    v_dist := public.haversine_m(p_lat, p_lng, v_site.latitude, v_site.longitude);
    if v_dist > v_site.radius_m then
      return jsonb_build_object('ok', false, 'error', 'outside_geofence',
                                'distance_m', round(v_dist::numeric, 0),
                                'radius_m', v_site.radius_m,
                                'site_name', v_site.name);
    end if;
  end if;

  if p_type = 'site_depart' then
    if p_site_id is null then return jsonb_build_object('ok', false, 'error', 'site_required'); end if;
    if p_site_id = v_shift.current_site_id then return jsonb_build_object('ok', false, 'error', 'same_site'); end if;
    if not exists (select 1 from public.site_assignments sa join public.work_sites w on w.id = sa.site_id
                   where sa.site_id = p_site_id and sa.employee_id = v_uid and w.active and w.deleted_at is null) then
      return jsonb_build_object('ok', false, 'error', 'site_not_authorized');
    end if;
    v_target := p_site_id;
  end if;

  -- Offline clock-in must not overlap the previous shift
  if p_type = 'clock_in' then
    if exists (select 1 from public.shifts where employee_id = v_uid and clock_out_at > v_time) then
      return jsonb_build_object('ok', false, 'error', 'overlaps_previous_shift');
    end if;
    begin
      insert into public.shifts (employee_id, status, current_site_id, clock_in_at, has_pending,
                                 last_lat, last_lng, last_accuracy_m, last_seen_at)
      values (v_uid, 'working', v_site.id, v_time, v_status = 'pending', p_lat, p_lng, p_accuracy,
              case when p_lat is not null then v_now end)
      returning * into v_shift;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_clocked_in');
    end;
  end if;

  v_site_for_event := case
    when p_type in ('clock_in', 'site_arrive') then v_site.id
    else v_shift.current_site_id end;

  if v_dist is null and p_lat is not null and v_site_for_event is not null then
    select public.haversine_m(p_lat, p_lng, latitude, longitude) into v_dist
      from public.work_sites where id = v_site_for_event;
  end if;

  insert into public.time_events (shift_id, employee_id, type, site_id, target_site_id, event_time,
                                  server_received_at, client_time, latitude, longitude, accuracy_m,
                                  distance_m, is_mocked, source, validation_status, client_uuid,
                                  selfie_path, created_by)
  values (v_shift.id, v_uid, p_type, v_site_for_event, v_target, v_time,
          v_now, p_client_time, p_lat, p_lng, p_accuracy,
          v_dist, coalesce(p_is_mocked, false), v_source, v_status, p_client_uuid,
          p_selfie_path, v_uid)
  returning id into v_event_id;

  update public.shifts set
    status          = v_new_status,
    current_site_id = case when p_type = 'site_depart' then null
                           when p_type in ('clock_in', 'site_arrive') then v_site.id
                           else current_site_id end,
    clock_out_at    = case when p_type = 'clock_out' then v_time else clock_out_at end,
    has_pending     = has_pending or v_status = 'pending',
    outside_area    = case when p_type in ('clock_in', 'site_arrive', 'site_depart', 'clock_out') then false else outside_area end,
    last_lat        = coalesce(p_lat, last_lat),
    last_lng        = coalesce(p_lng, last_lng),
    last_accuracy_m = coalesce(p_accuracy, last_accuracy_m),
    last_seen_at    = case when p_lat is not null then v_now else last_seen_at end,
    gps_lost_notified = case when p_lat is not null then false else gps_lost_notified end
  where id = v_shift.id;

  if p_type in ('clock_in', 'clock_out') then
    perform public.notify(null, p_type::text,
      case when p_type = 'clock_in' then 'Clock in' else 'Clock out' end,
      v_prof.full_name || case when p_type = 'clock_in' then ' started the day' else ' ended the day' end
        || coalesce(' at ' || (select name from public.work_sites where id = v_site_for_event), '') || '.',
      jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id,
                         'site_id', v_site_for_event, 'offline', p_offline));
  end if;

  return jsonb_build_object('ok', true, 'event_id', v_event_id, 'shift_id', v_shift.id,
                            'status', v_new_status, 'event_time', v_time,
                            'validation_status', v_status,
                            'distance_m', round(coalesce(v_dist, 0)::numeric, 0));
end $$;

-- ---------------------------------------------------------------------------
-- Location tracking — only accepted while a shift is open.
-- p_points: [{"lat":..,"lng":..,"accuracy":..,"mocked":false,"t":"2026-...Z"}, ...]
-- ---------------------------------------------------------------------------
create or replace function public.report_locations(p_points jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_shift public.shifts;
  v_site  public.work_sites;
  v_prof  public.profiles;
  p       jsonb;
  v_lat double precision; v_lng double precision; v_acc double precision;
  v_t     timestamptz;
  v_dist  double precision;
  v_inside boolean;
  v_prev  record;
  v_speed boolean;
  v_count int := 0;
  v_was_outside boolean;
  v_mocked boolean;
begin
  select * into v_shift from public.shifts where employee_id = v_uid and status <> 'closed' for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_open_shift', 'stop_tracking', true);
  end if;
  select * into v_prof from public.profiles where id = v_uid;
  v_was_outside := v_shift.outside_area;

  if v_shift.current_site_id is not null then
    select * into v_site from public.work_sites where id = v_shift.current_site_id;
  end if;

  for p in select * from jsonb_array_elements(coalesce(p_points, '[]'::jsonb)) order by (value->>'t') loop
    v_lat := (p->>'lat')::double precision;
    v_lng := (p->>'lng')::double precision;
    v_acc := (p->>'accuracy')::double precision;
    v_mocked := coalesce((p->>'mocked')::boolean, false);
    v_t   := least(coalesce((p->>'t')::timestamptz, now()), now());
    continue when v_lat is null or v_lng is null or v_t < v_shift.clock_in_at;

    v_inside := null; v_dist := null;
    if v_site.id is not null then
      v_dist   := public.haversine_m(v_lat, v_lng, v_site.latitude, v_site.longitude);
      -- tolerate GPS noise: outside only when the whole accuracy circle is beyond the radius
      v_inside := v_dist <= v_site.radius_m + least(coalesce(v_acc, 0), 50);
    end if;

    select latitude, longitude, recorded_at into v_prev from public.location_pings
     where shift_id = v_shift.id order by recorded_at desc limit 1;
    v_speed := v_prev.recorded_at is not null and v_t > v_prev.recorded_at and
               public.haversine_m(v_prev.latitude, v_prev.longitude, v_lat, v_lng)
                 / greatest(extract(epoch from v_t - v_prev.recorded_at), 1) > 70; -- > ~250 km/h

    insert into public.location_pings (shift_id, employee_id, latitude, longitude, accuracy_m, is_mocked,
                                       inside_area, distance_m, speed_flag, recorded_at)
    values (v_shift.id, v_uid, v_lat, v_lng, v_acc, v_mocked, v_inside, v_dist, coalesce(v_speed, false), v_t);
    v_count := v_count + 1;

    if v_mocked or coalesce(v_speed, false) then
      perform public.notify(null, 'mock_location', 'Suspicious GPS',
        v_prof.full_name || ' reported a simulated or implausible location.',
        jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id),
        'mockping:' || v_shift.id);
    end if;

    update public.shifts set last_lat = v_lat, last_lng = v_lng, last_accuracy_m = v_acc,
                             last_seen_at = greatest(coalesce(last_seen_at, v_t), v_t),
                             gps_lost_notified = false,
                             outside_area = case when v_shift.status in ('working', 'break') and v_inside is not null
                                                 then not v_inside else false end
     where id = v_shift.id;

    if v_shift.status in ('working', 'break') and v_inside = false and not v_was_outside then
      perform public.notify(null, 'left_area', 'Left authorized area',
        v_prof.full_name || ' is ' || round(v_dist::numeric) || ' m from ' || v_site.name || '.',
        jsonb_build_object('employee_id', v_uid, 'employee_name', v_prof.full_name, 'shift_id', v_shift.id,
                           'site_name', v_site.name, 'distance_m', round(v_dist::numeric)),
        'left:' || v_shift.id || ':' || to_char(v_t, 'YYYYMMDDHH24MI'));
      v_was_outside := true;
    elsif v_inside = true then
      v_was_outside := false;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'stored', v_count, 'outside_area', v_was_outside);
end $$;

-- ---------------------------------------------------------------------------
-- Admin actions on time records (always audited, originals preserved)
-- ---------------------------------------------------------------------------

-- Validate or reject an event that arrived offline
create or replace function public.validate_event(p_event_id uuid, p_valid boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ev public.time_events; v_after public.time_events;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.time_events where id = p_event_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_ev.validation_status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'not_pending'); end if;

  update public.time_events
     set validation_status = case when p_valid then 'valid' else 'rejected' end::public.validation_status,
         note = coalesce(p_note, note)
   where id = p_event_id returning * into v_after;

  update public.shifts s set has_pending = exists (
    select 1 from public.time_events e where e.shift_id = s.id and e.validation_status = 'pending')
   where s.id = v_ev.shift_id;

  perform public.audit(case when p_valid then 'validate_event' else 'reject_event' end,
                       'time_events', p_event_id::text, to_jsonb(v_ev), to_jsonb(v_after));
  return jsonb_build_object('ok', true);
end $$;

-- Insert a corrected/manual event, superseding the matching original (if any)
create or replace function public._apply_event_correction(
  p_shift_id uuid, p_employee uuid, p_type public.event_type, p_time timestamptz,
  p_source public.event_source, p_correction uuid, p_note text, p_site uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_old public.time_events; v_new uuid; v_shift public.shifts;
begin
  select * into v_shift from public.shifts where id = p_shift_id for update;

  if p_type = 'clock_out' and p_time < (select max(event_time) from public.v_effective_events
                                        where shift_id = p_shift_id and type <> 'clock_out') then
    raise exception 'correction_time_invalid';
  end if;
  if p_type = 'clock_in' and p_time > (select min(event_time) from public.v_effective_events
                                       where shift_id = p_shift_id and type <> 'clock_in') then
    raise exception 'correction_time_invalid';
  end if;
  if p_time > now() then
    raise exception 'correction_time_invalid';
  end if;

  if p_type in ('clock_in', 'clock_out') then
    select * into v_old from public.v_effective_events
     where shift_id = p_shift_id and type = p_type order by event_time limit 1;
  end if;

  insert into public.time_events (shift_id, employee_id, type, site_id, event_time, source,
                                  validation_status, correction_id, note, created_by)
  values (p_shift_id, p_employee, p_type,
          coalesce(p_site, v_old.site_id, v_shift.current_site_id,
                   (select site_id from public.time_events where shift_id = p_shift_id and site_id is not null
                    order by event_time desc limit 1)),
          p_time, p_source, 'valid', p_correction, p_note, auth.uid())
  returning id into v_new;

  if v_old.id is not null then
    update public.time_events set superseded_by = v_new where id = v_old.id;
  end if;

  if p_type = 'clock_in' then
    update public.shifts set clock_in_at = p_time where id = p_shift_id;
  elsif p_type = 'clock_out' then
    update public.shifts set status = 'closed', clock_out_at = p_time, outside_area = false where id = p_shift_id;
  end if;

  perform public.audit('correct_event', 'time_events', v_new::text, to_jsonb(v_old),
                       (select to_jsonb(t) from public.time_events t where id = v_new));
  return v_new;
end $$;

create or replace function public.review_correction(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_req   public.correction_requests;
  v_shift uuid;
  v_name  text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_req from public.correction_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_req.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'already_reviewed'); end if;

  if p_approve then
    if v_req.requested_start is not null then
      -- Entire missing shift
      if exists (select 1 from public.shifts
                 where employee_id = v_req.employee_id
                   and tstzrange(clock_in_at, coalesce(clock_out_at, now())) && tstzrange(v_req.requested_start, v_req.requested_end)) then
        return jsonb_build_object('ok', false, 'error', 'overlaps_existing_shift');
      end if;
      insert into public.shifts (employee_id, status, current_site_id, clock_in_at, clock_out_at)
      values (v_req.employee_id, 'closed', v_req.site_id, v_req.requested_start, v_req.requested_end)
      returning id into v_shift;
      insert into public.time_events (shift_id, employee_id, type, site_id, event_time, source, correction_id, note, created_by)
      values (v_shift, v_req.employee_id, 'clock_in',  v_req.site_id, v_req.requested_start, 'correction', v_req.id, v_req.reason, auth.uid()),
             (v_shift, v_req.employee_id, 'clock_out', v_req.site_id, v_req.requested_end,   'correction', v_req.id, v_req.reason, auth.uid());
    else
      v_shift := v_req.shift_id;
      if v_shift is null then
        -- find the shift of that day
        select id into v_shift from public.shifts
         where employee_id = v_req.employee_id and public.local_date(clock_in_at) = v_req.work_date
         order by clock_in_at desc limit 1;
      end if;
      if v_shift is null then return jsonb_build_object('ok', false, 'error', 'shift_not_found'); end if;
      begin
        perform public._apply_event_correction(v_shift, v_req.employee_id, v_req.event_type,
                                               v_req.requested_time, 'correction', v_req.id, v_req.reason, v_req.site_id);
      exception when raise_exception then
        return jsonb_build_object('ok', false, 'error', sqlerrm);
      end;
    end if;
  end if;

  update public.correction_requests
     set status = case when p_approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note,
         shift_id = coalesce(shift_id, v_shift)
   where id = p_id;

  perform public.audit(case when p_approve then 'approve_correction' else 'reject_correction' end,
                       'correction_requests', p_id::text, to_jsonb(v_req),
                       (select to_jsonb(c) from public.correction_requests c where id = p_id));

  perform public.notify(v_req.employee_id, 'correction_reviewed',
    case when p_approve then 'Correction approved' else 'Correction rejected' end,
    'Your time correction for ' || v_req.work_date || ' was ' || case when p_approve then 'approved' else 'rejected' end || '.',
    jsonb_build_object('request_id', p_id, 'approved', p_approve, 'work_date', v_req.work_date));

  return jsonb_build_object('ok', true, 'shift_id', v_shift);
end $$;

-- Admin closes a shift the employee forgot to close
create or replace function public.admin_close_shift(p_shift_id uuid, p_time timestamptz, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_shift public.shifts; v_last timestamptz;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_shift from public.shifts where id = p_shift_id;
  if not found or v_shift.status = 'closed' then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;
  select max(event_time) into v_last from public.v_effective_events where shift_id = p_shift_id;
  if p_time < v_last or p_time > now() then return jsonb_build_object('ok', false, 'error', 'invalid_time'); end if;
  if coalesce(length(trim(p_note)), 0) < 3 then return jsonb_build_object('ok', false, 'error', 'note_required'); end if;
  perform public._apply_event_correction(p_shift_id, v_shift.employee_id, 'clock_out', p_time, 'manual_admin', null, p_note);
  perform public.notify(v_shift.employee_id, 'shift_closed_by_admin', 'Shift closed by admin',
    'An administrator recorded your clock out. Reason: ' || p_note, jsonb_build_object('shift_id', p_shift_id));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Reports (security invoker: RLS decides what each caller can see)
-- Intervals are attributed to the local business day on which they start.
-- ---------------------------------------------------------------------------
create or replace function public.hours_daily(p_from date, p_to date, p_employee uuid default null)
returns table (employee_id uuid, work_date date, site_id uuid,
               work_minutes numeric, break_paid_minutes numeric, break_unpaid_minutes numeric,
               travel_minutes numeric, pending boolean)
language sql stable security invoker set search_path = public as $$
  with s as (select paid_break_max_minutes as pb, timezone as tz from public.company_settings where id = 1),
  i as (
    select v.*, (v.started_at at time zone s.tz)::date as d, s.pb
    from public.v_shift_intervals v, s
    where v.ended_at is not null
      and (p_employee is null or v.employee_id = p_employee)
      and (v.started_at at time zone s.tz)::date between p_from and p_to
  )
  select employee_id, d, coalesce(site_id, target_site_id),
         round(sum(case when kind = 'work'   then minutes else 0 end)::numeric, 2),
         round(sum(case when kind = 'break'  then least(minutes, pb) else 0 end)::numeric, 2),
         round(sum(case when kind = 'break'  then greatest(minutes - pb, 0) else 0 end)::numeric, 2),
         round(sum(case when kind = 'travel' then minutes else 0 end)::numeric, 2),
         bool_or(pending)
  from i
  group by employee_id, d, coalesce(site_id, target_site_id)
  order by d, employee_id;
$$;

-- Live dashboard counters
create or replace function public.dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.company_tz();
  v_today date := (now() at time zone v_tz)::date;
  v_dow int := extract(dow from (now() at time zone v_tz))::int;
  v_set public.company_settings;
  r jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_set from public.company_settings where id = 1;
  with emp as (select * from public.profiles where role = 'employee' and active and not blocked),
  today_shifts as (select * from public.shifts where (clock_in_at at time zone v_tz)::date = v_today),
  scheduled as (
    select e.id, ((v_today + (e.schedule -> v_dow::text ->> 'start')::time) at time zone v_tz) as start_at
    from emp e where e.schedule ? v_dow::text and e.schedule -> v_dow::text ->> 'start' is not null
  ),
  hrs as (select coalesce(sum(work_minutes + break_paid_minutes), 0) / 60.0 as h
          from public.hours_daily(v_today, v_today))
  select jsonb_build_object(
    'total_employees', (select count(*) from emp),
    'working',   (select count(*) from public.shifts where status = 'working'),
    'on_break',  (select count(*) from public.shifts where status = 'break'),
    'traveling', (select count(*) from public.shifts where status = 'traveling'),
    'outside_area', (select count(*) from public.shifts where status <> 'closed' and outside_area),
    'not_clocked_in', (select count(*) from emp where not exists (select 1 from today_shifts t where t.employee_id = emp.id)),
    'late', (select count(*) from scheduled sc
             where now() > sc.start_at + make_interval(mins => v_set.late_grace_minutes)
               and not exists (select 1 from today_shifts t where t.employee_id = sc.id and t.clock_in_at <= sc.start_at + make_interval(mins => v_set.late_grace_minutes))),
    'hours_today', round((select h from hrs)::numeric, 2),
    'active_sites', (select count(*) from public.work_sites where active and deleted_at is null
                     and (start_date is null or start_date <= v_today) and (end_date is null or end_date >= v_today)),
    'sites_in_use', (select count(distinct current_site_id) from public.shifts where status <> 'closed'),
    'pending_corrections', (select count(*) from public.correction_requests where status = 'pending'),
    'pending_events', (select count(*) from public.time_events where validation_status = 'pending'),
    'unread_alerts', (select count(*) from public.notifications where recipient_id is null and read_at is null
                      and created_at > now() - interval '24 hours'),
    'server_time', now()
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Self-service (employees cannot change their own pay, role, sites, etc.)
-- ---------------------------------------------------------------------------
create or replace function public.set_my_preferences(p_language text default null, p_push_token text default null)
returns void language sql security definer set search_path = public as $$
  update public.profiles set language = coalesce(p_language, language),
                             push_token = coalesce(p_push_token, push_token)
  where id = auth.uid();
$$;

create or replace function public.ack_privacy() returns void
language sql security definer set search_path = public as $$
  update public.profiles set privacy_ack_at = now() where id = auth.uid() and privacy_ack_at is null;
$$;

create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

-- Employees have no real e-mail: "forgot password" asks an admin to reset it.
-- Always returns the same response so it does not reveal which usernames exist.
create or replace function public.request_password_reset(p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare v_prof public.profiles;
begin
  select * into v_prof from public.profiles where username = lower(trim(p_username)) and role = 'employee';
  if found then
    perform public.notify(null, 'password_reset_request', 'Password reset requested',
      v_prof.full_name || ' (' || v_prof.username || ') asked for a password reset.',
      jsonb_build_object('employee_id', v_prof.id, 'employee_name', v_prof.full_name),
      'pwreset:' || v_prof.id || ':' || to_char(now(), 'YYYYMMDDHH24'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers: immutability, audit, automatic notifications
-- ---------------------------------------------------------------------------
create or replace function public.protect_time_events() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'time records cannot be deleted';
  end if;
  if (new.shift_id, new.employee_id, new.type, new.event_time, new.server_received_at, new.latitude,
      new.longitude, new.source, new.client_uuid, new.created_at)
     is distinct from
     (old.shift_id, old.employee_id, old.type, old.event_time, old.server_received_at, old.latitude,
      old.longitude, old.source, old.client_uuid, old.created_at) then
    raise exception 'time records are immutable; submit a correction instead';
  end if;
  return new;
end $$;
create trigger trg_time_events_protect before update or delete on public.time_events
  for each row execute function public.protect_time_events();

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  -- self-service preference changes (language, push token) are not audited
  if tg_table_name = 'profiles' and tg_op = 'UPDATE' then
    if auth.uid() = (to_jsonb(new) ->> 'id')::uuid and not public.is_admin() then
      return new;
    end if;
  end if;
  v_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id',
                   (to_jsonb(coalesce(new, old)) ->> 'site_id') || ':' || (to_jsonb(coalesce(new, old)) ->> 'employee_id'));
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, v_id,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger trg_audit_profiles    after insert or update or delete on public.profiles         for each row execute function public.audit_row();
create trigger trg_audit_sites       after insert or update or delete on public.work_sites       for each row execute function public.audit_row();
create trigger trg_audit_assignments after insert or delete           on public.site_assignments for each row execute function public.audit_row();
create trigger trg_audit_settings    after update                     on public.company_settings for each row execute function public.audit_row();
create trigger trg_audit_shifts_del  after delete                     on public.shifts           for each row execute function public.audit_row();

create or replace function public.notify_site_assigned() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_site public.work_sites;
begin
  select * into v_site from public.work_sites where id = new.site_id;
  perform public.notify(new.employee_id, 'site_assigned', 'New job site',
    'You were assigned to ' || v_site.name || coalesce(' — ' || v_site.city, '') || '.',
    jsonb_build_object('site_id', v_site.id, 'site_name', v_site.name));
  return new;
end $$;
create trigger trg_site_assigned after insert on public.site_assignments
  for each row execute function public.notify_site_assigned();

create or replace function public.notify_correction_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select full_name into v_name from public.profiles where id = new.employee_id;
  perform public.notify(null, 'correction_request', 'Time correction request',
    v_name || ' requested a correction for ' || new.work_date || '.',
    jsonb_build_object('request_id', new.id, 'employee_id', new.employee_id, 'employee_name', v_name,
                       'work_date', new.work_date));
  return new;
end $$;
create trigger trg_correction_created after insert on public.correction_requests
  for each row execute function public.notify_correction_request();

-- Employees may only create requests for themselves, always as pending
create or replace function public.guard_correction_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.employee_id := auth.uid();
    new.status := 'pending';
    new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    if new.shift_id is not null and not exists (select 1 from public.shifts where id = new.shift_id and employee_id = auth.uid()) then
      raise exception 'shift does not belong to you';
    end if;
  end if;
  return new;
end $$;
create trigger trg_correction_guard before insert on public.correction_requests
  for each row execute function public.guard_correction_insert();

-- ---------------------------------------------------------------------------
-- Periodic monitoring (scheduled with pg_cron, see 0004)
-- ---------------------------------------------------------------------------
create or replace function public.run_monitoring_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_set public.company_settings;
  v_tz text;
  v_today date;
  v_dow int;
  r record;
  v_late int := 0; v_forgot int := 0; v_limit int := 0; v_gps int := 0;
begin
  select * into v_set from public.company_settings where id = 1;
  v_tz := v_set.timezone;
  v_today := (now() at time zone v_tz)::date;
  v_dow := extract(dow from (now() at time zone v_tz))::int;

  -- 1) Late: scheduled today, has an active assigned site, not clocked in after grace
  for r in
    select p.id, p.full_name,
           ((v_today + (p.schedule -> v_dow::text ->> 'start')::time) at time zone v_tz) as start_at
    from public.profiles p
    where p.role = 'employee' and p.active and not p.blocked
      and p.schedule -> v_dow::text ->> 'start' is not null
      and exists (select 1 from public.site_assignments sa join public.work_sites w on w.id = sa.site_id
                  where sa.employee_id = p.id and w.active and w.deleted_at is null
                    and (w.start_date is null or w.start_date <= v_today)
                    and (w.end_date is null or w.end_date >= v_today))
  loop
    if now() > r.start_at + make_interval(mins => v_set.late_grace_minutes)
       and now() < r.start_at + interval '4 hours'
       and not exists (select 1 from public.shifts s where s.employee_id = r.id
                       and (s.clock_in_at at time zone v_tz)::date = v_today) then
      perform public.notify(null, 'late', 'Employee late',
        r.full_name || ' has not clocked in (scheduled ' || to_char(r.start_at at time zone v_tz, 'HH12:MI AM') || ').',
        jsonb_build_object('employee_id', r.id, 'employee_name', r.full_name),
        'late:' || r.id || ':' || v_today);
      perform public.notify(r.id, 'late_self', 'You have not clocked in',
        'Your shift started at ' || to_char(r.start_at at time zone v_tz, 'HH12:MI AM') || '.',
        '{}'::jsonb, 'lateself:' || r.id || ':' || v_today);
      v_late := v_late + 1;
    end if;
  end loop;

  -- 2) Forgot to clock out (past scheduled end + tolerance)
  for r in
    select s.id, s.employee_id, p.full_name, s.clock_in_at,
           (((s.clock_in_at at time zone v_tz)::date
             + (p.schedule -> extract(dow from s.clock_in_at at time zone v_tz)::int::text ->> 'end')::time) at time zone v_tz) as end_at
    from public.shifts s join public.profiles p on p.id = s.employee_id
    where s.status <> 'closed' and not s.forgot_notified
  loop
    if r.end_at is not null and now() > r.end_at + make_interval(mins => v_set.forgot_clockout_minutes) then
      update public.shifts set forgot_notified = true where id = r.id;
      perform public.notify(null, 'forgot_clock_out', 'Forgot to clock out?',
        r.full_name || ' is still clocked in after the scheduled end.',
        jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
      perform public.notify(r.employee_id, 'forgot_clock_out_self', 'Still clocked in',
        'Your scheduled shift has ended. Remember to CLOCK OUT.', jsonb_build_object('shift_id', r.id));
      v_forgot := v_forgot + 1;
    end if;
  end loop;

  -- 3) Shift longer than the configured limit
  for r in
    select s.id, s.employee_id, p.full_name from public.shifts s join public.profiles p on p.id = s.employee_id
    where s.status <> 'closed' and not s.limit_notified
      and now() - s.clock_in_at > make_interval(secs => (v_set.max_shift_hours * 3600)::int)
  loop
    update public.shifts set limit_notified = true where id = r.id;
    perform public.notify(null, 'shift_limit', 'Shift limit exceeded',
      r.full_name || ' has been clocked in for more than ' || v_set.max_shift_hours || ' hours.',
      jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
    v_limit := v_limit + 1;
  end loop;

  -- 4) GPS unavailable during an open shift
  for r in
    select s.id, s.employee_id, p.full_name from public.shifts s join public.profiles p on p.id = s.employee_id
    where s.status <> 'closed' and not s.gps_lost_notified
      and coalesce(s.last_seen_at, s.clock_in_at) < now() - make_interval(mins => v_set.gps_lost_minutes)
  loop
    update public.shifts set gps_lost_notified = true where id = r.id;
    perform public.notify(null, 'gps_lost', 'GPS unavailable',
      'No location received from ' || r.full_name || ' for ' || v_set.gps_lost_minutes || ' minutes.',
      jsonb_build_object('employee_id', r.employee_id, 'employee_name', r.full_name, 'shift_id', r.id));
    v_gps := v_gps + 1;
  end loop;

  return jsonb_build_object('late', v_late, 'forgot', v_forgot, 'limit', v_limit, 'gps_lost', v_gps);
end $$;

create or replace function public.purge_old_locations() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.location_pings
   where recorded_at < now() - make_interval(days => (select location_retention_days from public.company_settings where id = 1));
  get diagnostics n = row_count;
  return n;
end $$;
