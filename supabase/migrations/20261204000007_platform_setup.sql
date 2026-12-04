-- One-time bootstrap of the first ONOOBI Super Admin.
-- The setup code (only its SHA-256 hash is stored) is used once by the Edge Function `platform-setup`,
-- which works only while no platform admin exists. No policies: only the service role can read it.
create table if not exists public.platform_setup (
  id int primary key default 1 check (id = 1),
  token_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.platform_setup enable row level security;
revoke all on public.platform_setup from anon, authenticated;
-- insert the hash with:  insert into public.platform_setup (token_hash) values ('<sha256 hex>');
