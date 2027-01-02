-- W2. Keep the existing route writer and its permissions intact. A phone
-- requesting adaptive timing learns one bit on an authenticated receipt.
begin;
create function public.gw_save_party_walk_batch(
  p_player uuid, p_party uuid, p_token_hash text, p_walk uuid, p_started bigint,
  p_marker boolean, p_now bigint, p_points jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  receipt jsonb;
  private_solo boolean;
begin
  receipt := public.gw_save_party_route_batch(
    p_player, p_party, p_token_hash, p_walk, p_started, p_marker, p_now, p_points
  );
  -- The writer holds the party and membership locks until this call returns.
  -- Legacy sessions and timed transitions still need the original handlers.
  if p_walk is null or receipt->>'ended' is distinct from 'false' then
    return receipt;
  end if;
  select exists (
    select 1 from public.parties p
     where p.id = p_party and p.status = 'active' and p.visibility = 'private'
       and not exists (
         select 1 from public.party_members m
          where m.party_id = p.id and m.player_id <> p_player
       )
  ) into private_solo;
  return receipt || jsonb_build_object('private_solo', private_solo);
end
$$;
revoke all on function public.gw_save_party_walk_batch(uuid,uuid,text,uuid,bigint,boolean,bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.gw_save_party_walk_batch(uuid,uuid,text,uuid,bigint,boolean,bigint,jsonb)
  to service_role;
commit;
