-- W1. Only the server supplies the hashed session token, receipt IDs and
-- validated coordinates. Never expose this function to a phone or browser.
begin;
create function public.gw_save_party_route_batch(
  p_player uuid, p_party uuid, p_token_hash text, p_walk uuid, p_started bigint,
  p_marker boolean, p_now bigint, p_points jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  session_row record;
  trip record;
  joined_ms bigint;
  start_ms bigint;
  deadline_ms bigint;
  end_ms bigint;
  ended boolean;
  accepted jsonb;
  latest uuid;
  marker_failed boolean := false;
begin
  -- Match validateAccountSession for a current session. A legacy token must
  -- still go through the existing authorizer (including its session upgrade).
  select s.id, s.expires_at into session_row
    from public.gridwild_account_sessions s
    join public.gridwild_accounts a on a.id = s.account_id
    where a.player_id = p_player and s.token_hash = p_token_hash for update of s;
  if not found then return '{"legacy":true}'::jsonb; end if;
  if session_row.expires_at is null or session_row.expires_at <= now() then
    raise sqlstate 'PT401' using message = 'GridWild account session expired.';
  end if;

  -- Serialize with End and with late distance recalculation. Let the shared
  -- timing handler change state and publish its events on a timer boundary.
  select status, coalesce(starts_at, created_at) as started, duration_minutes, ended_at
    into trip from public.parties where id = p_party for no key update;
  if not found then raise sqlstate 'PT404' using message = 'Party not found.'; end if;
  ended := trip.status = 'ended';
  start_ms := floor(extract(epoch from trip.started) * 1000);
  if trip.duration_minutes > 0 then deadline_ms := start_ms + trip.duration_minutes::bigint * 60000; end if;
  if (not ended and deadline_ms <= p_now) or (trip.status = 'scheduled' and start_ms <= p_now) then
    return '{"legacy":true}'::jsonb;
  end if;

  select floor(extract(epoch from joined_at) * 1000) into joined_ms
    from public.party_members where party_id = p_party and player_id = p_player for share;
  if not found then raise sqlstate 'PT403' using message = 'Join this party to access it.'; end if;
  if p_walk is not null and not ended then
    perform 1 from public.player_state
      where player_id = p_player and active_party_id = p_party for share;
    if not found or p_started + 5000 < joined_ms then
      raise sqlstate 'PT403' using message = 'Walk no longer active.';
    end if;
  end if;
  if ended and trip.ended_at is null then
    raise sqlstate 'PT409' using message = 'Waiting for party end time.';
  end if;
  start_ms := greatest(0, start_ms, joined_ms);
  end_ms := least(deadline_ms, floor(extract(epoch from trip.ended_at) * 1000)::bigint);

  -- A retry acknowledges the same eligible IDs, including rows already saved.
  -- Return the receipt in capture-array order even for an out-of-order batch.
  with eligible as (
    select r.*, item.ord from jsonb_array_elements(p_points) with ordinality item(val, ord)
    cross join lateral jsonb_to_record(item.val) r(id uuid, time bigint, lat float8, lng float8, accuracy float8)
    where r.time >= start_ms and (end_ms is null or r.time <= end_ms)
  ), inserted as (
    insert into public.party_route_points(id, player_id, party_id, lat, lng, accuracy_meters, created_at)
      select id, p_player, p_party, lat, lng, accuracy, to_timestamp(time / 1000.0)
      from eligible on conflict (id) do nothing
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'time', time) order by ord), '[]'::jsonb),
    (select id from eligible where time <= p_now and time > p_now - 240000 order by time desc limit 1)
    into accepted, latest from eligible;

  if p_marker and p_walk is not null and not ended and latest is not null then
    begin
      perform public.gw_walk_marker(p_player, p_party, p_walk, latest);
    exception when others then
      -- Visibility is best effort. A failed marker must not lose a GPS batch.
      marker_failed := true;
    end;
  end if;
  update public.gridwild_account_sessions set last_seen_at = now() where id = session_row.id;
  return jsonb_build_object('ended', ended, 'accepted', accepted, 'marker_failed', marker_failed);
end
$$;
revoke all on function public.gw_save_party_route_batch(uuid,uuid,text,uuid,bigint,boolean,bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.gw_save_party_route_batch(uuid,uuid,text,uuid,bigint,boolean,bigint,jsonb)
  to service_role;
commit;
