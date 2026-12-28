-- Native 3B. The app has no SQL access. Only the Edge Function may redeem
-- random, single-use tickets. pg_net queues the ticket after commit.
create extension if not exists pg_net with schema extensions;
create schema if not exists gw_push;
revoke all on schema gw_push from public, anon, authenticated;
create table gw_push.devices (
  binding uuid primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  session_id uuid not null references public.gridwild_account_sessions(id) on delete cascade,
  token text unique not null,
  registered_at timestamptz not null default now(),
  last_test timestamptz
);
create index on gw_push.devices (player_id);
create table gw_push.events (
  ticket uuid primary key default gen_random_uuid(),
  kind text not null,
  destination text not null,
  audience uuid[] not null,
  created_at timestamptz not null default now()
);
create index on gw_push.events(created_at);

-- Called with the SHA-256 digest used by GridWild's account-session verifier.
create function public.gw_push_register(p_player uuid,p_digest text,p_binding uuid,p_token text)
returns boolean language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
  select s.id into sid from public.gridwild_account_sessions s
    join public.gridwild_accounts a on a.id=s.account_id
    where a.player_id=p_player and s.token_hash=p_digest and s.expires_at>now();
  if sid is null or length(p_token) not between 40 and 1024 then return false; end if;
  delete from gw_push.devices where binding=p_binding and player_id=p_player;
  insert into gw_push.devices(binding,player_id,session_id,token)
    values(p_binding,p_player,sid,p_token)
    on conflict(token) do update set binding=excluded.binding,player_id=excluded.player_id,
      session_id=excluded.session_id,registered_at=now();
  return true;
end $$;

create function public.gw_push_remove(p_binding uuid)
returns void language sql security definer set search_path='' as $$
  delete from gw_push.devices where binding=p_binding
$$;

create function public.gw_push_test(p_player uuid,p_digest text,p_binding uuid)
returns text language sql security definer set search_path='' as $$
  update gw_push.devices d set last_test=now()
  from public.gridwild_account_sessions s
  where d.binding=p_binding and d.player_id=p_player and d.session_id=s.id
    and s.token_hash=p_digest and s.expires_at>now()
    and (d.last_test is null or d.last_test<now()-interval '1 minute')
  returning d.token
$$;

create function public.gw_push_claim(p_ticket uuid)
returns table(binding uuid,token text,kind text,destination text)
language sql security definer set search_path='' as $$
  with event as (delete from gw_push.events where ticket=p_ticket returning *)
  select d.binding,d.token,e.kind,e.destination from event e
    join gw_push.devices d on d.binding=any(e.audience)
    join public.gridwild_account_sessions s on s.id=d.session_id
    where s.expires_at>now() and e.created_at>now()-interval '3 minutes'
$$;

revoke execute on function public.gw_push_register(uuid,text,uuid,text),public.gw_push_remove(uuid),
  public.gw_push_test(uuid,text,uuid),public.gw_push_claim(uuid) from public,anon,authenticated;
grant execute on function public.gw_push_register(uuid,text,uuid,text),public.gw_push_remove(uuid),
  public.gw_push_test(uuid,text,uuid),public.gw_push_claim(uuid) to service_role;

create function gw_push.queue() returns trigger language plpgsql security definer set search_path='' as $$
declare sender uuid; recipient uuid; kind text; dest text; audience uuid[]; ticket uuid;
begin
  if not exists(select from gw_push.devices) then return new; end if;
  if tg_table_name='player_interactions' then
    if new.status<>'pending' or new.type not in ('party_invite','party_join_request','friend_request','chat_request','vista_share')
        or new.expires_at<=now() then return new; end if;
    sender:=new.sender_player_id;
    recipient:=new.recipient_player_id;
    kind:=new.type;
    dest:=new.id::text;
  elsif tg_table_name='chat_messages' then
    sender:=new.sender_player_id;
    dest:=new.room_id::text;
    if new.room_type='direct' then
      kind:='direct';
      select case when i.sender_player_id=sender then i.recipient_player_id else i.sender_player_id end into recipient
        from public.player_interactions i where i.room_id=new.room_id and i.type='chat_request'
        and i.status='accepted' and sender in (i.sender_player_id,i.recipient_player_id) limit 1;
      if recipient is null then return new; end if;
    elsif new.room_type='party' then
      kind:='party_chat';
      if not exists(select from public.party_members m where m.party_id=new.room_id and m.player_id=sender)
        then return new; end if;
    else return new; end if;
  elsif tg_table_name='surveys' then
    if new.public_mode not in ('public','unlisted') or new.survey_json is not distinct from old.survey_json
      then return new; end if;
    sender:=new.owner_player_id;
    kind:='survey';
    dest:=new.id;
  else return new; end if;
  select array_agg(d.binding) into audience from gw_push.devices d
    join public.gridwild_account_sessions s on d.session_id=s.id
    where s.expires_at>now() and d.player_id<>sender
    and (d.player_id=recipient
      or (kind='party_chat' and exists (select from public.party_members m
        where m.party_id::text=dest and m.player_id=d.player_id))
      or (kind='survey' and exists (select from public.player_surveys ps
        where ps.survey_id=dest and ps.player_id=d.player_id and ps.joined)))
    and not exists (select from public.player_blocks b where
      (b.blocker_player_id=sender and b.blocked_player_id=d.player_id) or
      (b.blocker_player_id=d.player_id and b.blocked_player_id=sender));
  if audience is null then return new; end if;
  delete from gw_push.events where created_at<now()-interval '3 minutes';
  insert into gw_push.events(kind,destination,audience) values(kind,dest,audience)
    returning events.ticket into ticket;
  perform net.http_post(url:='https://kobwzvhhiiffatdzzpyk.supabase.co/functions/v1/field-push',
    body:=jsonb_build_object('action','deliver','ticket',ticket),timeout_milliseconds:=25000);
  return new;
exception when others then
  -- A notification failure must never fail the original chat, invitation or edit.
  raise warning 'GridWild push queue failed (%)',sqlstate;
  return new;
end $$;
create trigger gw_push_interactions after insert on public.player_interactions for each row execute function gw_push.queue();
create trigger gw_push_messages after insert on public.chat_messages for each row execute function gw_push.queue();
create trigger gw_push_surveys after update of survey_json on public.surveys for each row execute function gw_push.queue();
