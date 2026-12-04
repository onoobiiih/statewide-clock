\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
-- fixtures (as superuser = service role)
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1','admin@x'),('00000000-0000-0000-0000-0000000000e1','joao@x'),('00000000-0000-0000-0000-0000000000e2','maria@x');
insert into profiles (id, role, full_name, username, hourly_rate) values
 ('00000000-0000-0000-0000-0000000000a1','admin','Admin','admin',0),
 ('00000000-0000-0000-0000-0000000000e1','employee','João Silva','joao',30),
 ('00000000-0000-0000-0000-0000000000e2','employee','Maria Lopes','maria',28);
insert into work_sites (id,name,city,state,latitude,longitude,radius_m) values
 ('00000000-0000-0000-0000-000000000051','Revere — House 01','Revere','MA',42.4084,-71.0120,100);
insert into work_sites (id,name,city,state,latitude,longitude,radius_m) values
 ('00000000-0000-0000-0000-000000000052','Lynn — Kitchen job','Lynn','MA',42.4668,-70.9495,50),
 ('00000000-0000-0000-0000-000000000053','Unassigned site','Boston','MA',42.36,-71.06,100);
insert into site_assignments values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-0000000000e1'),
                                    ('00000000-0000-0000-0000-000000000052','00000000-0000-0000-0000-0000000000e1');
select 'notif after assignment', count(*) from notifications where type='site_assigned';

-- ===== as employee João =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'T1 outside', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4184,-71.0120, 10);
select 'T2 inaccurate', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4084,-71.0120, 120);
select 'T3 not authorized', clock_event('clock_in','00000000-0000-0000-0000-000000000053', 42.36,-71.06, 5);
select 'T4 mocked', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4084,-71.0120, 5, true);
select 'T5 break before in', clock_event('start_break');
-- offline day in the past (5h ago) so durations are non-zero
select 'T6 offline in', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4085,-71.0121, 8, false, '11111111-1111-1111-1111-111111111111', now()-interval '5 hours', true)->>'ok';
select 'T7 duplicate', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4085,-71.0121, 8, false, '11111111-1111-1111-1111-111111111111', now()-interval '5 hours', true)->>'duplicate';
select 'T8 second clock in', clock_event('clock_in','00000000-0000-0000-0000-000000000051', 42.4085,-71.0121, 8)->>'error';
select 'T9 break', clock_event('start_break',null,42.4085,-71.0121,8,false,gen_random_uuid(), now()-interval '3 hours', true)->>'ok';
select 'T10 end break', clock_event('end_break',null,42.4085,-71.0121,8,false,gen_random_uuid(), now()-interval '150 minutes', true)->>'ok';
select 'T11 out of order', clock_event('start_break',null,42.4085,-71.0121,8,false,gen_random_uuid(), now()-interval '4 hours', true)->>'error';
select 'T12 depart', clock_event('site_depart','00000000-0000-0000-0000-000000000052',42.4085,-71.0121,8,false,gen_random_uuid(), now()-interval '2 hours', true)->>'ok';
select 'T13 arrive outside', clock_event('site_arrive','00000000-0000-0000-0000-000000000052',42.4600,-70.9495,8,false,gen_random_uuid(), now()-interval '100 minutes', true);
select 'T14 arrive', clock_event('site_arrive','00000000-0000-0000-0000-000000000052',42.4668,-70.9496,8,false,gen_random_uuid(), now()-interval '100 minutes', true)->>'ok';
select 'T15 ping outside', report_locations('[{"lat":42.4700,"lng":-70.9495,"accuracy":10,"t":"2099-01-01T00:00:00Z"}]');
select 'T16 ping again outside (no new alert)', report_locations(jsonb_build_array(jsonb_build_object('lat',42.4702,'lng',-70.9495,'accuracy',10,'t',now())));
select 'T17 shift state', status, outside_area from shifts;
select 'T18 out', clock_event('clock_out',null,42.4668,-70.9496,8)->>'ok';
select 'T19 ping after out', report_locations('[{"lat":42.4,"lng":-71,"accuracy":5}]')->>'error';
select 'T20 intervals';
select kind, coalesce(s.name,'-'), round(minutes) from v_shift_intervals v left join work_sites s on s.id=coalesce(v.site_id, v.target_site_id) order by started_at;
select 'T21 hours_daily', employee_id is not null, work_minutes, break_paid_minutes, break_unpaid_minutes, travel_minutes, pending from hours_daily(current_date-1, current_date+1);
-- RLS checks
select 'T22 direct insert blocked';
do $$ begin
  begin insert into time_events(shift_id,employee_id,type,event_time) select id, employee_id,'clock_in',now() from shifts limit 1; raise notice 'FAIL inserted';
  exception when insufficient_privilege then raise notice 'ok: %', sqlerrm; end;
end $$;
update profiles set hourly_rate = 999 where id = auth.uid();
select 'T23 rate unchanged', hourly_rate from profiles where id = auth.uid();
select 'T24 sees sites', count(*) from work_sites;
insert into correction_requests (employee_id, work_date, event_type, requested_time, reason)
  values ('00000000-0000-0000-0000-0000000000e2', current_date, 'clock_out', now()-interval '10 minutes', 'forgot to clock out');
select 'T25 correction forced to self', employee_id = auth.uid() from correction_requests;
select 'T26 dashboard forbidden';
do $$ begin perform dashboard_stats(); raise notice 'FAIL'; exception when others then raise notice 'ok: %', sqlerrm; end $$;

-- ===== Maria cannot see João =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select 'T27 maria sees shifts', count(*) from shifts;
select 'T28 maria sees notifs', count(*) from notifications;

-- ===== admin =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select 'T29 admin sees notifs', type from notifications where recipient_id is null order by created_at;
select 'T30 validate', validate_event(id, true) from time_events where validation_status='pending' limit 1;
select 'T31 review', review_correction(id, true, 'ok') from correction_requests;
select 'T32 events after correction', type, source, superseded_by is not null from time_events where type='clock_out' order by created_at;
select 'T33 dashboard', dashboard_stats();
select 'T34 audit rows', action, entity from audit_log order by id desc limit 5;
-- immutability even for admin via direct update
select 'T34b bad correction';
insert into correction_requests (employee_id, work_date, event_type, requested_time, reason)
  values ('00000000-0000-0000-0000-0000000000e1', current_date, 'clock_out', now()-interval '9 hours', 'test bad');
select review_correction(id, true) from correction_requests where reason='test bad';
reset role;
do $$ begin update time_events set event_time = now() where type='clock_in'; raise notice 'FAIL'; exception when others then raise notice 'ok immutable: %', sqlerrm; end $$;
do $$ begin delete from time_events; raise notice 'FAIL'; exception when others then raise notice 'ok undeletable: %', sqlerrm; end $$;
update profiles set schedule = jsonb_build_object(extract(dow from now() at time zone 'America/New_York')::int::text,
  jsonb_build_object('start', to_char((now() at time zone 'America/New_York') - interval '1 hour','HH24:MI'), 'end', to_char((now() at time zone 'America/New_York') - interval '2 minutes','HH24:MI')))
 where username='maria';
insert into site_assignments values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-0000000000e2');
select 'T35a monitoring late', run_monitoring_checks();
update company_settings set forgot_clockout_minutes = 0;
insert into shifts (employee_id, status, clock_in_at, current_site_id) values ('00000000-0000-0000-0000-0000000000e2','working', now()-interval '13 hours','00000000-0000-0000-0000-000000000051');
select 'T35 monitoring', run_monitoring_checks();
