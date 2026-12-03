-- Long-lived grants are encrypted by Netlify and tied to verified player identity.
create table if not exists public.gridwild_inat_connections (
  player_id uuid primary key references public.players(id) on delete cascade,
  inat_user_id bigint not null unique,
  inat_login text not null,
  oauth_token_encrypted text not null,
  oauth_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (player_id, inat_user_id)
    references public.gridwild_player_inat_accounts(player_id, inat_user_id)
    on delete cascade
);

alter table public.gridwild_inat_connections enable row level security;
revoke all on table public.gridwild_inat_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.gridwild_inat_connections to service_role;
