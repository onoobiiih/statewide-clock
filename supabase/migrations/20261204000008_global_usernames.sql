-- Employee logins are global ("MarceloSW" → marcelosw@employees.onoobi.app): no Company ID at sign-in.
-- A username exists only once on the platform.
create unique index if not exists memberships_username_global on public.memberships (username);

-- Password reset by username only (company code optional, kept for old clients)
create or replace function public.request_password_reset(p_company_code text, p_username text) returns void
language plpgsql security definer set search_path = public as $$
declare v_mem public.memberships; v_name text;
begin
  select m.* into v_mem from public.memberships m
   where m.username = lower(trim(p_username))
     and (coalesce(trim(p_company_code), '') = ''
          or m.company_id = (select id from public.companies where code = upper(trim(p_company_code))))
   limit 1;
  if found then
    select full_name into v_name from public.profiles where id = v_mem.user_id;
    perform public.notify(v_mem.company_id, null, 'password_reset_request', 'Password reset requested',
      v_name || ' (' || v_mem.username || ') asked for a password reset.',
      jsonb_build_object('employee_id', v_mem.user_id, 'employee_name', v_name),
      'pwreset:' || v_mem.user_id || ':' || to_char(now(), 'YYYYMMDDHH24'));
  end if;
end $$;
