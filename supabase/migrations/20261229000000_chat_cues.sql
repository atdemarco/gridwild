-- New messages only. Keep one pointer per recipient, room and author.
begin;
create schema if not exists gw_chat;
revoke all on schema gw_chat from public, anon, authenticated;
create table gw_chat.unread (
  recipient uuid not null references public.players(id) on delete cascade,
  room_type text not null,
  room_id uuid not null,
  sender_player_id uuid not null references public.players(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  created_at timestamptz not null,
  primary key (recipient, room_type, room_id, sender_player_id)
);
create index on gw_chat.unread(message_id);
revoke all on gw_chat.unread from public, anon, authenticated;

-- Used at delivery and again at refresh, so a block, departure or expiry
-- takes effect even if the message was sent earlier.
create function gw_chat.allowed(who uuid, kind text, room uuid, author uuid, sent timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select who <> author and not exists (
    select from public.player_blocks b where
      (b.blocker_player_id = who and b.blocked_player_id = author) or
      (b.blocker_player_id = author and b.blocked_player_id = who)
  ) and case kind
    when 'direct' then exists (
      select from public.player_interactions i where i.room_id = room
        and i.type = 'chat_request' and i.status = 'accepted'
        and who in (i.sender_player_id, i.recipient_player_id)
        and author in (i.sender_player_id, i.recipient_player_id)
    )
    when 'party' then exists (
      select from public.parties p join public.party_members m on m.party_id = p.id
      where p.id = room and m.player_id = who and m.joined_at <= sent and p.status <> 'ended'
        and (coalesce(p.duration_minutes,0) <= 0 or
          coalesce(p.starts_at,p.created_at) + p.duration_minutes * interval '1 minute' > now())
    )
    else false end
$$;

create function gw_chat.deliver() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into gw_chat.unread as u
  select distinct r.player_id, new.room_type, new.room_id, new.sender_player_id, new.id, new.created_at
  from (
    select case when i.sender_player_id = new.sender_player_id then i.recipient_player_id
      else i.sender_player_id end as player_id
    from public.player_interactions i where new.room_type = 'direct' and i.room_id = new.room_id
      and i.type = 'chat_request' and i.status = 'accepted'
      and new.sender_player_id in (i.sender_player_id,i.recipient_player_id)
    union all
    select m.player_id from public.party_members m where new.room_type = 'party'
      and m.party_id = new.room_id and exists (select from public.party_members s
        where s.party_id = new.room_id and s.player_id = new.sender_player_id)
  ) r
  where gw_chat.allowed(r.player_id, new.room_type, new.room_id, new.sender_player_id, new.created_at)
  on conflict (recipient, room_type, room_id, sender_player_id) do update
    set message_id = excluded.message_id, created_at = excluded.created_at
    where u.created_at <= excluded.created_at;
  return new;
end $$;
create trigger gw_chat_deliver after insert on public.chat_messages
  for each row execute function gw_chat.deliver();

-- Only the session-validated inbox endpoint may supply p_player.
create function public.gw_chat_unread(p_player uuid, p_seen uuid[] default '{}')
returns table(room_type text, room_id uuid, sender_player_id uuid, message_id uuid, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  -- Advance only through a message that was displayed. A newer arrival wins.
  delete from gw_chat.unread u where u.recipient = p_player and (
    exists (select from public.chat_messages m where m.id = any(p_seen)
      and m.room_type = u.room_type and m.room_id = u.room_id
      and (m.id = u.message_id or m.created_at > u.created_at))
    or not gw_chat.allowed(u.recipient,u.room_type,u.room_id,u.sender_player_id,u.created_at)
  );
  return query select u.room_type,u.room_id,u.sender_player_id,u.message_id,u.created_at
    from gw_chat.unread u where u.recipient = p_player
      and gw_chat.allowed(u.recipient,u.room_type,u.room_id,u.sender_player_id,u.created_at)
    order by u.created_at desc;
end $$;
revoke all on function public.gw_chat_unread(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.gw_chat_unread(uuid,uuid[]) to service_role;
commit;
