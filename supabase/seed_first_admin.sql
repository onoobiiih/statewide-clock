-- Run ONCE in the Supabase SQL editor after creating the first admin user in
-- Authentication → Users → "Add user" (with a real e-mail and "Auto confirm user").
-- Replace the e-mail and name below.

insert into public.profiles (id, role, full_name, username, must_change_password)
select id, 'admin', 'Company Administrator', 'admin', false
from auth.users
where email = 'owner@yourcompany.com'
on conflict (id) do update set role = 'admin';

-- Optional: company defaults
update public.company_settings
   set company_name = 'StateWide',
       timezone     = 'America/New_York'
 where id = 1;
