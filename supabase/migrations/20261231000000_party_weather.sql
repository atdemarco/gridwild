-- Only the party API may record or read these snapshots. No location or provider payload.
create table public.party_weather (
  party_id uuid not null references public.parties(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  sampled_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  conditions jsonb not null,
  primary key (party_id, player_id, sampled_at)
);
alter table public.party_weather enable row level security;
revoke all on public.party_weather from public, anon, authenticated;
grant select, insert on public.party_weather to service_role;
