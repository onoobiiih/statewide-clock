-- Allow deleting a whole company (cascade): audit rows are skipped once the company itself is gone.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text; v_row jsonb := to_jsonb(coalesce(new, old)); v_company uuid;
begin
  if tg_table_name = 'profiles' and tg_op = 'UPDATE' then
    if auth.uid() = (to_jsonb(new) ->> 'id')::uuid then return new; end if;  -- self-service preferences
  end if;
  v_company := case when tg_table_name = 'companies' then (v_row ->> 'id')::uuid else (v_row ->> 'company_id')::uuid end;
  if tg_op = 'DELETE' and not exists (select 1 from public.companies where id = v_company) then
    return old;  -- cascading delete of the company
  end if;
  v_id := coalesce(v_row ->> 'id', (v_row ->> 'site_id') || ':' || (v_row ->> 'employee_id'), v_row ->> 'company_id');
  insert into public.audit_log (company_id, actor_id, action, entity, entity_id, before, after)
  values (v_company, auth.uid(), lower(tg_op), tg_table_name, v_id,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
