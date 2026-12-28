-- Never copy screen-off coordinates into the general nearby feed.
-- Only one reference to an existing route point is needed per walker.
begin;
create schema if not exists gw_walk;
revoke all on schema gw_walk from public, anon, authenticated;
create table gw_walk.markers (
  player_id uuid primary key references public.players(id) on delete cascade,
  walk_id uuid not null,
  point_id uuid not null references public.party_route_points(id) on delete cascade,
  captured timestamptz not null
);
create index on gw_walk.markers(point_id);
create index on gw_walk.markers(captured);
revoke all on gw_walk.markers from public, anon, authenticated;

create function public.gw_walk_marker(p_player uuid, p_party uuid, p_walk uuid, p_point uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_point is null then
    delete from gw_walk.markers where player_id=p_player and walk_id=p_walk;
    return;
  end if;
  delete from gw_walk.markers where captured <= now() - interval '4 minutes';
  insert into gw_walk.markers as old (player_id,walk_id,point_id,captured)
  select r.player_id,p_walk,r.id,r.created_at
    from public.party_route_points r
    join public.player_presence h on h.player_id=r.player_id and h.visibility='visible'
    join public.player_state s on s.player_id=r.player_id and s.active_party_id=r.party_id
    join public.party_members m on m.player_id=r.player_id and m.party_id=r.party_id
    join public.parties p on p.id=r.party_id and p.status='active'
   where r.id=p_point and r.player_id=p_player and r.party_id=p_party
     and r.created_at >= m.joined_at and r.created_at > now()-interval '4 minutes'
     and r.created_at <= now() and (h.last_seen_at is null or h.last_seen_at < r.created_at)
  on conflict(player_id) do update set point_id=excluded.point_id, walk_id=excluded.walk_id,
    captured=excluded.captured where excluded.captured > old.captured;
end $$;

create function public.gw_walk_nearby(p_viewer uuid, p_party uuid)
returns table(player_id uuid,lat double precision,lng double precision,
  accuracy_meters double precision,last_seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.player_id,r.lat::float8,r.lng::float8,r.accuracy_meters::float8,b.captured
    from gw_walk.markers b
    join public.party_route_points r on r.id=b.point_id and r.player_id=b.player_id
    join public.parties p on p.id=r.party_id and p.status='active'
    join public.player_state s on s.player_id=b.player_id and s.active_party_id=p.id
    join public.player_state v on v.player_id=p_viewer and v.active_party_id=p.id
    join public.party_members m on m.party_id=p.id and m.player_id=b.player_id
    join public.party_members vm on vm.party_id=p.id and vm.player_id=p_viewer
    join public.player_presence h on h.player_id=b.player_id and h.visibility='visible'
   where p.id=p_party and b.player_id<>p_viewer
     and b.captured > now()-interval '4 minutes'
     and b.captured >= greatest(m.joined_at,vm.joined_at)
     and (h.last_seen_at is null or h.last_seen_at < b.captured)
     and (coalesce(p.duration_minutes,0)<=0 or
          coalesce(p.starts_at,p.created_at)+p.duration_minutes*interval '1 minute'>now())
     and not exists(select from public.player_blocks k where
       (k.blocker_player_id=p_viewer and k.blocked_player_id=b.player_id) or
       (k.blocker_player_id=b.player_id and k.blocked_player_id=p_viewer))
   order by b.captured desc limit 50
$$;
revoke all on function public.gw_walk_marker(uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.gw_walk_nearby(uuid,uuid) from public, anon, authenticated;
grant execute on function public.gw_walk_marker(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.gw_walk_nearby(uuid,uuid) to service_role;
commit;
