-- Requires netlify/schema/player_interactions.sql and the account/iNat migrations.
-- All new tables and RPCs are available only to authenticated Netlify handlers.
begin;

alter table public.player_interactions
  drop constraint if exists player_interactions_type_check,
  add constraint player_interactions_type_check
    check (type in ('chat_request', 'party_invite', 'party_join_request', 'friend_request'));

-- A single accepted request represents both sides of the friendship.
create unique index if not exists gridwild_friend_pair
  on public.player_interactions (least(sender_player_id, recipient_player_id),
                                 greatest(sender_player_id, recipient_player_id))
  where type = 'friend_request' and status in ('pending', 'accepted');

-- Keep bearer links out of parties.* responses and public map data.
create table if not exists public.gridwild_party_links (
  party_id uuid primary key references public.parties(id) on delete cascade,
  token uuid unique not null default gen_random_uuid()
);
create table if not exists public.gridwild_social_preferences (
  player_id uuid primary key references public.players(id) on delete cascade,
  inat_discoverable boolean not null default true
);
-- Store no message text, credentials or links. A reservation survives an ambiguous send.
create table if not exists public.gridwild_party_messages (
  party_id uuid references public.parties(id) on delete cascade,
  recipient_id bigint not null,
  sender_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (party_id, recipient_id)
);
create index if not exists gridwild_party_messages_sender
  on public.gridwild_party_messages (sender_id, created_at);

alter table public.gridwild_party_links enable row level security;
alter table public.gridwild_social_preferences enable row level security;
alter table public.gridwild_party_messages enable row level security;
revoke all on public.gridwild_party_links, public.gridwild_social_preferences,
  public.gridwild_party_messages from public, anon, authenticated;
grant select, insert, update, delete on public.gridwild_party_links,
  public.gridwild_social_preferences, public.gridwild_party_messages to service_role;

create or replace function public.reserve_party_message(
  viewer uuid, party uuid, target bigint, link_token uuid
) returns text language plpgsql set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(viewer::text, 0));
  if not exists (select 1 from gridwild_party_links where party_id = party and token = link_token)
    then return 'stale'; end if;
  if (select count(*) from gridwild_party_messages
      where sender_id = viewer and created_at > now() - interval '10 minutes') >= 5
    or (select count(*) from gridwild_party_messages
      where sender_id = viewer and created_at > now() - interval '24 hours') >= 20
    then return 'limited'; end if;
  insert into gridwild_party_messages (party_id, recipient_id, sender_id)
    values (party, target, viewer) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  return 'reserved';
end $$;

-- Directory reads never expose private credentials, prior party names, or arbitrary
-- account links. Only resolve IDs already supplied by iNaturalist, after filtering blocks.
create or replace function public.party_invite_candidates(
  viewer uuid, party uuid, source text, term text, inat_ids bigint[]
) returns table (
  player_id uuid, username text, inat_id bigint, friendship text, request_id uuid,
  joined boolean, invited boolean
) language sql stable set search_path = public, pg_temp as $$
  with friends as (
    select case when sender_player_id = viewer then recipient_player_id else sender_player_id end as other,
      case when status = 'accepted' then 'friends'
           when sender_player_id = viewer then 'sent' else 'received' end as state, id
    from player_interactions
    where type = 'friend_request' and status in ('pending', 'accepted')
      and viewer in (sender_player_id, recipient_player_id)
  ), recent as (
    select them.player_id as other, max(them.joined_at) as last_met
    from party_members me join party_members them using (party_id)
    where source = 'recent' and me.player_id = viewer and me.party_id <> party
    group by them.player_id
  ), candidates as (
    select a.player_id as pid, a.username as login, null::bigint as iid,
      r.last_met, true as visible
    from gridwild_accounts a
    left join recent r on r.other = a.player_id
    where (source = 'search' and length(term) >= 2 and starts_with(a.username, lower(term)))
       or (source = 'friends' and exists
            (select 1 from friends f where f.other = a.player_id and f.state = 'friends'))
       or (source = 'recent' and r.other is not null)
    union all
    select c.player_id, a.username, i.id, null, coalesce(p.inat_discoverable, true)
    from unnest(inat_ids) as i(id)
    left join gridwild_inat_connections c on c.inat_user_id = i.id
    left join gridwild_accounts a on a.player_id = c.player_id
    left join gridwild_social_preferences p on p.player_id = c.player_id
    where source = 'inat'
  )
  select case when c.visible then c.pid end, case when c.visible then c.login end,
    c.iid, case when c.visible then f.state end, case when c.visible then f.id end,
    c.visible and exists (select 1 from party_members m where m.party_id = party and m.player_id = c.pid),
    (c.visible and exists (select 1 from player_interactions x where x.type = 'party_invite'
      and x.status = 'pending' and x.party_id = party and x.recipient_player_id = c.pid
      and (x.expires_at is null or x.expires_at > now())))
    or exists (select 1 from gridwild_party_messages d where d.party_id = party and d.recipient_id = c.iid)
  from candidates c left join friends f on f.other = c.pid
  where c.pid is distinct from viewer
    and not exists (select 1 from player_blocks b where
      (b.blocker_player_id = viewer and b.blocked_player_id = c.pid)
      or (b.blocked_player_id = viewer and b.blocker_player_id = c.pid))
  order by c.last_met desc nulls last, c.login
  limit case when source = 'inat' then null when source = 'friends' then 1000 else 30 end
$$;

revoke all on function public.reserve_party_message(uuid,uuid,bigint,uuid),
  public.party_invite_candidates(uuid,uuid,text,text,bigint[]) from public, anon, authenticated;
grant execute on function public.reserve_party_message(uuid,uuid,bigint,uuid),
  public.party_invite_candidates(uuid,uuid,text,text,bigint[]) to service_role;
commit;
