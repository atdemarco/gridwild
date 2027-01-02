-- W3. Only wake a signed-in client's existing readers. Never publish a row,
-- player identifier, location, room name, photo, message or credential.
begin;
create schema gw_live;
revoke all on schema gw_live from public, anon, authenticated;
create table gw_live.feeds (
  session_id uuid primary key references public.gridwild_account_sessions(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  topic text unique not null,
  expires_at timestamptz not null
);
create index on gw_live.feeds(player_id, expires_at);
revoke all on gw_live.feeds from public, anon, authenticated;

-- A five-minute, unguessable receive-only capability. The authenticated inbox
-- renews it without a separate HTTP request. Rotate after expiry, even if the
-- same account token is still valid. No auth token goes into a socket.
create function public.gw_open_live_feed(p_player uuid, p_token_hash text)
returns jsonb language sql security definer set search_path = '' as $$
  insert into gw_live.feeds as f (session_id, player_id, topic, expires_at)
  select s.id, a.player_id, 'gw-' || gen_random_uuid()::text,
    least(s.expires_at, now() + interval '5 minutes')
  from public.gridwild_account_sessions s join public.gridwild_accounts a on a.id=s.account_id
  where s.token_hash = p_token_hash and a.player_id = p_player and s.expires_at > now()
  on conflict (session_id) do update set
    topic = case when f.expires_at > now() and f.player_id = excluded.player_id
      then f.topic else excluded.topic end,
    expires_at = excluded.expires_at, player_id = excluded.player_id
  returning jsonb_build_object('topic', topic, 'ttl', floor(extract(epoch from expires_at - now())))
$$;
revoke all on function public.gw_open_live_feed(uuid,text) from public,anon,authenticated;
grant execute on function public.gw_open_live_feed(uuid,text) to service_role;

-- GridWild authenticates its own accounts. Supabase's publishable key has
-- role anon. Only an active topic issued to the signed-in session can join.
create function gw_live.may_receive() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from gw_live.feeds f join public.gridwild_account_sessions s on s.id=f.session_id
    where f.topic = realtime.topic() and f.expires_at > now() and s.expires_at > now())
$$;
revoke all on function gw_live.may_receive() from public,anon,authenticated;
grant execute on function gw_live.may_receive() to anon;
create policy gridwild_receive_live on realtime.messages for select to anon
  using (extension = 'broadcast' and topic = (select realtime.topic()) and (select gw_live.may_receive()));

-- Recheck the lease at delivery. Supabase checks a channel's RLS policy on
-- join, so just expiring a join permission would leave an old socket active.
create function gw_live.hint(audience uuid[], kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare dest text; emitted text; tag text;
begin
  if coalesce(cardinality(audience),0) = 0 then return; end if;
  -- Multi-row evidence, read receipts and membership edits can all touch
  -- many rows. Send each kind once per recipient per transaction.
  emitted := coalesce(current_setting('gw_live.emitted',true),'');
  for dest in
    select f.topic from gw_live.feeds f
    join public.gridwild_account_sessions s on s.id=f.session_id
    join public.gridwild_accounts a on a.id=s.account_id and a.player_id=f.player_id
    where f.player_id=any(audience) and f.expires_at > now() and s.expires_at > now()
  loop
    tag := dest || '/' || kind || ';';
    if strpos(emitted,tag) > 0 then continue; end if;
    perform realtime.send('{}'::jsonb, kind, dest, true);
    emitted := emitted || tag;
    perform set_config('gw_live.emitted',emitted,true);
  end loop;
end $$;

-- Unread pointers are already filtered by gw_chat.allowed for blocks,
-- accepted direct chats, membership and time. Read receipts sync other devices.
create function gw_live.changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who uuid; party uuid; kind text; audience uuid[];
begin
  if tg_table_schema = 'gw_chat' then
    if tg_op = 'DELETE' then perform gw_live.hint(array[old.recipient],'inbox');
    else perform gw_live.hint(array[new.recipient],'chat'); end if;
  elsif tg_table_name = 'player_interactions' then
    if tg_op = 'DELETE' then audience := array[old.sender_player_id,old.recipient_player_id];
    else audience := array[new.sender_player_id,new.recipient_player_id]; end if;
    perform gw_live.hint(audience,'inbox');
  elsif tg_table_name = 'player_blocks' then
    if tg_op = 'DELETE' then audience := array[old.blocker_player_id,old.blocked_player_id];
    else audience := array[new.blocker_player_id,new.blocked_player_id]; end if;
    perform gw_live.hint(audience,'access');
  elsif tg_table_name = 'player_state' then
    perform gw_live.hint(array[new.player_id],'roster');
  else
    if tg_table_name = 'parties' then
      party := new.id;
    elsif tg_op = 'DELETE' then
      party := old.party_id;
      if tg_table_name = 'party_members' then who := old.player_id; end if;
    else
      party := new.party_id;
    end if;
    kind := case when tg_table_name in ('party_members','parties') then 'roster' else 'party' end;
    select array_agg(m.player_id) into audience from public.party_members m where m.party_id=party;
    -- Include the departed member so their other devices drop the old party.
    if who is not null then audience := array_append(audience,who); end if;
    perform gw_live.hint(audience,kind);
  end if;
  return null;
exception when others then
  raise warning 'GridWild live hint skipped (%)',sqlstate;
  return null;
end $$;

-- One hint per other member's active session for a whole GPS batch. No
-- loopback to the walker, no fan-out to nearby strangers or solo sessions.
create function gw_live.routes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare audience uuid[];
begin
  select array_agg(distinct m.player_id) into audience
  from (select distinct party_id,player_id from fixes) changed
  join public.parties p on p.id=changed.party_id and p.status='active'
  join public.party_members m on m.party_id=changed.party_id and m.player_id<>changed.player_id
  where not exists (select from public.player_blocks b where
    (b.blocker_player_id=m.player_id and b.blocked_player_id=changed.player_id) or
    (b.blocker_player_id=changed.player_id and b.blocked_player_id=m.player_id));
  perform gw_live.hint(audience,'route');
  return null;
exception when others then
  raise warning 'GridWild route hint skipped (%)',sqlstate;
  return null;
end $$;
revoke all on function gw_live.hint(uuid[],text), gw_live.changed(), gw_live.routes()
  from public,anon,authenticated;
create trigger gw_hint_unread after insert or update or delete on gw_chat.unread
  for each row execute function gw_live.changed();
create trigger gw_hint_interactions after insert or update or delete on public.player_interactions
  for each row execute function gw_live.changed();
create trigger gw_hint_blocks after insert or delete on public.player_blocks
  for each row execute function gw_live.changed();
create trigger gw_hint_state after update of active_party_id on public.player_state
  for each row when (new.active_party_id is distinct from old.active_party_id) execute function gw_live.changed();
create trigger gw_hint_members after insert or update or delete on public.party_members
  for each row execute function gw_live.changed();
create trigger gw_hint_party after update of status, visibility, name, starts_at, duration_minutes on public.parties
  for each row when ((new.status,new.visibility,new.name,new.starts_at,new.duration_minutes) is distinct from
    (old.status,old.visibility,old.name,old.starts_at,old.duration_minutes)) execute function gw_live.changed();
create trigger gw_hint_activity after insert on public.party_events
  for each row execute function gw_live.changed();
create trigger gw_hint_evidence after insert or update or delete on public.party_evidence
  for each row execute function gw_live.changed();
create trigger gw_hint_routes after insert on public.party_route_points
  referencing new table as fixes for each statement execute function gw_live.routes();
commit;
