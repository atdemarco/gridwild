-- One immutable composition per shared revision. Inbox references and external
-- links use distinct IDs so a mail ID can never act as a public bearer token.
create table public.vista_snapshots (
  id uuid primary key default gen_random_uuid(),
  vista_id uuid not null references public.vistas(id) on delete cascade,
  revision timestamptz not null,
  scene jsonb not null,
  link_token uuid unique,
  unique (vista_id, revision)
);
alter table public.vista_snapshots enable row level security;
revoke all on public.vista_snapshots from public,anon,authenticated;
grant select,insert,update,delete on public.vista_snapshots to service_role;

alter table public.player_interactions
  drop constraint player_interactions_type_check,
  add constraint player_interactions_type_check
    check (type in ('chat_request','party_invite','party_join_request','friend_request','vista_share')),
  add column vista_snapshot_id uuid references public.vista_snapshots(id) on delete cascade;
create unique index vista_mail_pending on public.player_interactions
  (vista_snapshot_id,sender_player_id,recipient_player_id) where type='vista_share' and status='pending';
create index vista_mail_snapshot on public.player_interactions(vista_snapshot_id)
  where vista_snapshot_id is not null;

create function public.revoke_unpublished_vista() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.vista_snapshots where vista_id=new.id;
  return new;
end;
$$;
revoke all on function public.revoke_unpublished_vista() from public,anon,authenticated;
create trigger vista_unpublished after update of visibility on public.vistas
  for each row when (old.visibility='public' and new.visibility='private')
  execute function public.revoke_unpublished_vista();

create function public.gridwild_vista_share(p_player uuid,p_action text,p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  vid uuid := (p->>'id')::uuid;
  target uuid := (p->>'recipient')::uuid;
  source public.vistas;
  snap public.vista_snapshots;
  result jsonb;
begin
  if p_action='snapshot' then
    select s.* into snap from public.vista_snapshots s
    where s.link_token=vid or (s.id=vid and exists (
      select 1 from public.player_interactions i
      where i.vista_snapshot_id=s.id and i.type='vista_share' and i.status='pending'
        and i.recipient_player_id=p_player and not exists (
          select from public.player_blocks b where
            (b.blocker_player_id=p_player and b.blocked_player_id=i.sender_player_id) or
            (b.blocker_player_id=i.sender_player_id and b.blocked_player_id=p_player))));
    if not found then return null; end if;
    return jsonb_build_object('items',jsonb_build_array(snap.scene ||
      jsonb_build_object('snapshot',vid,'forwardable',coalesce(snap.link_token=vid,false))));
  end if;
  if p_player is null then return null; end if;
  if p_action='recipients' then
    select coalesce(jsonb_agg(jsonb_build_object('id',player_id,'username',username)), '[]')
      into result from public.party_invite_candidates(p_player,null,
        case when p->>'term'='' then 'friends' else 'search' end,p->>'term','{}'::bigint[]);
    return jsonb_build_object('items',result);
  end if;
  if p_action='revoke' then
    perform 1 from public.vistas where id=vid and player_id=p_player for update;
    if not found then return null; end if;
    delete from public.vista_snapshots where vista_id=vid;
    return '{"ok":true}';
  end if;
  if p_action not in ('link','mail') then return null; end if;
  if p_action='mail' then
    if target is null or target=p_player or
      not exists(select from public.gridwild_accounts where player_id=target) or
      exists(select from public.player_blocks where
        (blocker_player_id=p_player and blocked_player_id=target) or
        (blocked_player_id=p_player and blocker_player_id=target)) then
      return '{"error":"recipient"}';
    end if;
    perform pg_advisory_xact_lock(hashtext('vista-mail:' || p_player::text));
    if (select count(*) from public.player_interactions where type='vista_share'
        and sender_player_id=p_player and created_at>now()-interval '1 minute')>=10
      then return '{"error":"limit"}'; end if;
  end if;
  if p ? 'snapshot' then
    -- Only an existing unlisted link can be forwarded. Never promote mail.
    select * into snap from public.vista_snapshots where link_token=(p->>'snapshot')::uuid for share;
    if not found then return null; end if;
  else
    select * into source from public.vistas where id=vid and
      (player_id=p_player or visibility='public') and updated_at=(p->>'revision')::timestamptz for share;
    if not found then return null; end if;
    insert into public.vista_snapshots(vista_id,revision,scene)
      select vid,source.updated_at,jsonb_build_object('title',source.title,'description',source.description,
        'creator',coalesce(nullif(display_name,''),'Explorer'),'view_state',source.view_state)
        from public.players where id=source.player_id
      on conflict(vista_id,revision) do nothing;
    select * into snap from public.vista_snapshots where vista_id=vid and revision=source.updated_at for update;
  end if;
  if p_action='link' then
    if snap.link_token is null then
      update public.vista_snapshots set link_token=gen_random_uuid() where id=snap.id
        returning link_token into snap.link_token;
    end if;
    return jsonb_build_object('token',snap.link_token);
  end if;
  insert into public.player_interactions(type,sender_player_id,recipient_player_id,vista_snapshot_id,payload)
    values ('vista_share',p_player,target,snap.id,jsonb_build_object('title',snap.scene->>'title'))
    on conflict do nothing;
  return jsonb_build_object('sent',found);
end;
$$;
revoke all on function public.gridwild_vista_share(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.gridwild_vista_share(uuid,text,jsonb) to service_role;
