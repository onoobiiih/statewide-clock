\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
-- ===== v2 data that must survive the migration was created by scenario.sql before 0005? (we run 0005 on a DB that already has data)
select 'M1 companies', code, trade_name, status from companies;
select 'M2 memberships', username, role, status from memberships order by username;
select 'M3 emails', email from auth.users order by email;
select 'M4 shifts linked', count(*) filter (where company_id is not null), count(*) from shifts;
select 'M5 events linked', count(*) filter (where company_id is not null), count(*) from time_events;
select 'M6 backup rows', (select count(*) from backup_v2.time_events), (select count(*) from backup_v2.profiles);

-- ===== second company
insert into auth.users values ('00000000-0000-0000-0000-0000000000b1','owner@prime.com'),('00000000-0000-0000-0000-0000000000b2','x@y');
insert into profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000b1','Paula Prime'),('00000000-0000-0000-0000-0000000000b2','Pedro Prime');
select 'C1 create', (create_company('{"trade_name":"Prime Cleaning","email":"owner@prime.com","industry":"House Cleaning","owner_username":"paula"}', '00000000-0000-0000-0000-0000000000b1'))->>'status';
select 'C2 code', code ~ '^PC-[0-9]{5}$' from companies where trade_name='Prime Cleaning';
insert into memberships (company_id, user_id, role, username) select id, '00000000-0000-0000-0000-0000000000b2','employee','pedro' from companies where trade_name='Prime Cleaning';
insert into work_sites (company_id, name, latitude, longitude, radius_m) select id, 'Prime House', 40.0, -74.0, 100 from companies where trade_name='Prime Cleaning';
insert into site_assignments (site_id, employee_id) select id, '00000000-0000-0000-0000-0000000000b2' from work_sites where name='Prime House';
-- forged assignment: StateWide employee on a Prime site must fail
do $$ begin
  insert into site_assignments (site_id, employee_id) select id, '00000000-0000-0000-0000-0000000000e1' from work_sites where name='Prime House';
  raise notice 'FAIL forged assignment';
exception when others then raise notice 'ok forged assignment blocked: %', sqlerrm; end $$;

-- ===== Prime owner while company is pending (manual approval default)
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'P1 owner sees own company', count(*) from companies;
select 'P2 owner sees prime sites', count(*) from work_sites;
select 'P3 cannot clock (pending)', clock_event((select id from companies where trade_name='Prime Cleaning'),'clock_in') ->> 'error';
-- cannot elevate company status through update
do $$ begin
  update companies set status='active' where trade_name='Prime Cleaning'; raise notice 'FAIL status update allowed';
exception when insufficient_privilege then raise notice 'ok status column protected'; end $$;
reset role;

-- ===== platform admin approves
insert into auth.users values ('00000000-0000-0000-0000-0000000000f1','founder@onoobi.com');
insert into profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000f1','Founder');
insert into platform_admins values ('00000000-0000-0000-0000-0000000000f1');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select 'S1 platform companies', count(*) from platform_companies();
select 'S2 approve', platform_set_company_status((select id from companies where trade_name='Prime Cleaning'), 'trial') ->> 'ok';
select 'S3 platform cannot read shifts without session', count(*) from shifts;
select 'S4 support w/o reason', start_support_session((select id from companies where code='SW-10482'), 'short') ->> 'error';
select 'S5 support with reason', start_support_session((select id from companies where code='SW-10482'), 'Customer asked help with a timesheet', 30) ->> 'ok';
select 'S6 platform reads SW shifts during session', count(*) > 0 from shifts;
select 'S7 still cannot read Prime shifts', count(*) from shifts where company_id = (select id from companies where trade_name='Prime Cleaning');
reset role;

-- ===== Prime employee clocks in (approved now)
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select 'E1 prime clock in', clock_event((select id from companies where trade_name='Prime Cleaning'),'clock_in',(select id from work_sites where name='Prime House'),40.0001,-74.0001,8) ->> 'ok';
select 'E2 sees only own shifts', count(*) from shifts;
select 'E3 cannot see StateWide sites', count(*) from work_sites where company_id = (select id from companies where code='SW-10482');
select 'E4 cannot clock into SW', clock_event((select id from companies where code='SW-10482'),'clock_in') ->> 'error';
select 'E5 cannot read other members', count(*) from memberships;
reset role;

-- ===== StateWide owner (migrated admin) cannot see Prime
select id as prime from companies where trade_name='Prime Cleaning' \gset
select id as prime_site from work_sites where name='Prime House' \gset
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select 'X1 SW owner sees companies', string_agg(code, ',') from companies;
select 'X2 SW owner sees Prime shifts', count(*) from shifts where company_id = (select id from companies where trade_name='Prime Cleaning');
select 'X3 SW owner sees Prime profiles', count(*) from profiles where id = '00000000-0000-0000-0000-0000000000b2';
select 'X4 dashboard prime forbidden';
do $$ begin perform dashboard_stats((select id from companies where trade_name='Prime Cleaning')); raise notice 'FAIL';
exception when others then raise notice 'ok: %', sqlerrm; end $$;
select 'X5 SW dashboard', (dashboard_stats((select id from companies where code='SW-10482')) ->> 'total_employees');
select 'X6 SW hours', count(*) from hours_daily((select id from companies where code='SW-10482'), current_date - 2, current_date + 1);
\set ON_ERROR_STOP 0
insert into work_sites (company_id, name, latitude, longitude) values (:'prime', 'evil', 1, 1);
update work_sites set name = 'hacked' where id = :'prime_site';
select 'X8 Prime site untouched', name from work_sites where id = :'prime_site';
select 'X9 forged correction', 1;
insert into correction_requests (company_id, employee_id, work_date, event_type, requested_time, reason)
  values (:'prime', '00000000-0000-0000-0000-0000000000b2', current_date, 'clock_out', now(), 'forged by other tenant');
\set ON_ERROR_STOP 1
select 'X7 SW notifications only own', count(*) filter (where company_id <> (select id from companies where code='SW-10482')) from notifications;
reset role;
select 'X10 prime site name after attack', name from work_sites where id = :'prime_site';
select 'X11 forged corrections stored', count(*) from correction_requests where reason = 'forged by other tenant';
select 'Z monitoring', run_monitoring_checks();
