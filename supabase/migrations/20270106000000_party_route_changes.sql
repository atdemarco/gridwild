-- W4. A short change history for active parties. The authoritative GPS data
-- stays in party_route_points. Never use a phone's capture time as a cursor.
begin;
create schema gw_routes;
revoke all on schema gw_routes from public, anon, authenticated;
create table gw_routes.batches (
  party_id uuid not null references public.parties(id) on delete cascade,
  revision bigint not null,
  point_ids uuid[],
  primary key (party_id, revision)
);
revoke all on gw_routes.batches from public, anon, authenticated;

create function gw_routes.record_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  affected uuid[];
  trip uuid;
  ids uuid[];
  rev bigint;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct party_id) into affected from added;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct party_id) into affected from removed;
  else
    select array_agg(party_id) into affected from
      (select party_id from added union select party_id from removed) moved;
  end if;

  -- Use the same lock order as gw_route_distance_changed. Readers must
  -- never see a later revision while an earlier batch can still commit.
  for trip in select id from public.parties where id=any(affected) and status <> 'ended'
              order by id for no key update loop
    if tg_op = 'INSERT' then
      select array_agg(id) into ids from added where party_id=trip;
    elsif tg_op = 'DELETE' then
      select array_agg(id) into ids from removed where party_id=trip;
    else
      select array_agg(id) into ids from
        (select id from added where party_id=trip union select id from removed where party_id=trip) changed;
    end if;
    select coalesce(max(revision),0)+1 into rev from gw_routes.batches where party_id=trip;
    -- A large administrative rewrite forces a snapshot without retaining all its IDs.
    insert into gw_routes.batches values (trip,rev,case when cardinality(ids)<=2000 then ids end);
    if rev > 64 then
      delete from gw_routes.batches where party_id=trip and revision <= rev-64;
    end if;
  end loop;
  return null;
end $$;

create function gw_routes.finish() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from gw_routes.batches where party_id=new.id;
  return null;
end $$;
revoke all on function gw_routes.record_changes(), gw_routes.finish() from public,anon,authenticated;
create trigger gw_sync_insert after insert on public.party_route_points
  referencing new table as added for each statement execute function gw_routes.record_changes();
create trigger gw_sync_update after update on public.party_route_points
  referencing old table as removed new table as added for each statement execute function gw_routes.record_changes();
create trigger gw_sync_delete after delete on public.party_route_points
  referencing old table as removed for each statement execute function gw_routes.record_changes();
create trigger gw_sync_finish after update of status on public.parties
  for each row when (new.status='ended' and old.status is distinct from new.status)
  execute function gw_routes.finish();

-- The functions authenticate the viewer before this service-only call.
-- STABLE gives the returned points and revision the same database snapshot.
create function public.gw_party_route_page(p_player uuid,p_party uuid,p_since bigint,p_after uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  head bigint;
  floor_rev bigint;
  ids uuid[];
  rows_json jsonb;
  gone uuid[];
  next_id uuid;
  base bigint;
begin
  if not exists(select from public.party_members where player_id=p_player and party_id=p_party) then
    raise sqlstate 'PT403' using message='Join this party to access it.';
  end if;
  if not exists(select from public.parties where id=p_party and status='active') then
    return null;
  end if;
  select coalesce(max(revision),0),
    greatest(coalesce(min(revision)-1,0),coalesce(max(revision) filter(where point_ids is null),0))
    into head,floor_rev from gw_routes.batches where party_id=p_party;

  if p_after is null and p_since between floor_rev and head then
    base := p_since;
    if p_since < head then
      select array_agg(id) into ids from (
        select distinct unnest(point_ids) as id from gw_routes.batches
        where party_id=p_party and revision>p_since limit 2001
      ) changed;
      if cardinality(ids)>2000 then base := null; end if;
    end if;
  end if;

  if base is null then
    -- Page by immutable ID. The HUD orders the assembled route by capture
    -- time and reconciles any changes committed while downloading the pages.
    with page as materialized (
      select r.* from public.party_route_points r where r.party_id=p_party
        and (p_after is null or r.id>p_after) order by r.id limit 1001
    )
    select jsonb_agg(to_jsonb(r) order by r.id),
      case when (select count(*) from page)>1000 then (select id from page order by id offset 999 limit 1) end
      into rows_json,next_id from (select * from page order by id limit 1000) r;
  elsif ids is not null then
    select jsonb_agg(to_jsonb(r)) filter(where r.id is not null),
      array_agg(c.id) filter(where r.id is null)
      into rows_json,gone from unnest(ids) c(id) left join public.party_route_points r
        on r.party_id=p_party and r.id=c.id;
  end if;

  return jsonb_build_object('route',coalesce(rows_json,'[]'::jsonb),
    'route_sync',jsonb_build_object('party_id',p_party,'base',base,'revision',head,
      'next',next_id,'removed',coalesce(gone,'{}'::uuid[])));
end $$;
revoke all on function public.gw_party_route_page(uuid,uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.gw_party_route_page(uuid,uuid,bigint,uuid) to service_role;
commit;
