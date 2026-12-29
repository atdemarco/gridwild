-- Finished trips have one distance, including trips closed by the timer.
-- Keep null for a live walk. Zero is a valid measurement for a stationary party.
alter table public.parties add column route_distance_meters bigint;
create index if not exists gw_party_route_order
  on public.party_route_points (party_id, player_id, created_at, id);

-- Match _trip-finds.js: sum legs within a walker, ignoring jumps >= 500 m.
create function public.gw_party_distance(p_party uuid) returns bigint
language sql stable set search_path = '' as $$
  with points as (
    select radians(lat) as y, radians(lng) as x,
      lag(radians(lat)) over w as prev_y, lag(radians(lng)) over w as prev_x
    from public.party_route_points
    where party_id = p_party and lat between -90 and 90 and lng between -180 and 180
    window w as (partition by player_id order by created_at, id)
  ), legs as (
    select 12742000.0 * asin(sqrt(least(1.0,
      sin((y-prev_y)/2)^2 + cos(prev_y)*cos(y)*sin((x-prev_x)/2)^2
    ))) as meters from points where prev_y is not null
  )
  select coalesce(round(sum(meters) filter (where meters < 500)), 0)::bigint from legs
$$;

create function public.gw_finish_party_distance() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.route_distance_meters := case when new.status = 'ended' or new.ended_at is not null
    then public.gw_party_distance(new.id) end;
  return new;
end
$$;
create trigger gw_finish_party_distance before insert or update of status, ended_at
  on public.parties for each row execute function public.gw_finish_party_distance();

-- A final offline batch can arrive after End. Serialize with the ending
-- transaction, then refresh once per affected closed party, never per point.
create function public.gw_route_distance_changed() returns trigger
language plpgsql set search_path = '' as $$
declare
  affected uuid[];
  trip record;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct party_id) into affected from added;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct party_id) into affected from removed;
  else
    select array_agg(party_id) into affected from
      (select party_id from added union select party_id from removed) ids;
  end if;
  for trip in select id,status,ended_at from public.parties where id = any(affected)
              order by id for no key update loop
    if trip.status = 'ended' or trip.ended_at is not null then
      update public.parties set route_distance_meters = public.gw_party_distance(trip.id)
        where id = trip.id;
    end if;
  end loop;
  return null;
end
$$;
create trigger gw_route_inserted after insert on public.party_route_points
  referencing new table as added for each statement execute function public.gw_route_distance_changed();
create trigger gw_route_updated after update on public.party_route_points
  referencing old table as removed new table as added for each statement execute function public.gw_route_distance_changed();
create trigger gw_route_deleted after delete on public.party_route_points
  referencing old table as removed for each statement execute function public.gw_route_distance_changed();

-- Refresh existing public iNat labels in one call. Never change counts,
-- exclusions, coordinates or the identity of the observation or walker.
create function public.gw_refresh_party_taxa(p_party uuid, p_rows jsonb) returns integer
language plpgsql set search_path = '' as $$
declare changed integer;
begin
  update public.party_evidence e set taxon = r.taxon, iconic_taxon = r.iconic_taxon
    from jsonb_to_recordset(p_rows) as r(player_id uuid,draft_id text,taxon text,iconic_taxon text)
    where e.party_id = p_party and e.player_id = r.player_id and e.draft_id = r.draft_id
      and r.draft_id ~ '^inat:[1-9][0-9]*$' and nullif(trim(r.taxon),'') is not null
      and (e.taxon,e.iconic_taxon) is distinct from (r.taxon,r.iconic_taxon);
  get diagnostics changed = row_count;
  return changed;
end
$$;
revoke all on function public.gw_party_distance(uuid), public.gw_finish_party_distance(),
  public.gw_route_distance_changed(), public.gw_refresh_party_taxa(uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.gw_party_distance(uuid), public.gw_finish_party_distance(),
  public.gw_route_distance_changed(), public.gw_refresh_party_taxa(uuid,jsonb) to service_role;

update public.parties set route_distance_meters = public.gw_party_distance(id)
  where (status='ended' or ended_at is not null) and route_distance_meters is null;
