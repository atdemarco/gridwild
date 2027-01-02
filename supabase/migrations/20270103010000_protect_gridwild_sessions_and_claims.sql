-- GridWild signs players in and verifies identification claims on the server.
-- Neither table needs direct Data API access from a browser or phone.
begin;
set local lock_timeout = '3s';

alter table public.gridwild_account_sessions enable row level security;
alter table public.identification_claims enable row level security;
revoke all on table public.gridwild_account_sessions, public.identification_claims
  from public, anon, authenticated;
grant select, insert, update, delete on table public.gridwild_account_sessions, public.identification_claims
  to service_role;

commit;
