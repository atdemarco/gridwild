-- Unlisted, immutable snapshots. The editable Wildlist stays on the device.
-- Resolve the ordered IDs against public iNaturalist data at viewing time.
create table public.wildlist_snapshots (
  token uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.players(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  observation_ids bigint[] not null check (
    cardinality(observation_ids) between 1 and 200
    and array_position(observation_ids, null) is null
    and 0 < all(observation_ids)
  ),
  created_at timestamptz not null default now(),
  unique (owner_id, title, observation_ids)
);
alter table public.wildlist_snapshots enable row level security;
revoke all on public.wildlist_snapshots from public, anon, authenticated;
grant select, insert, delete on public.wildlist_snapshots to service_role;

create function public.gridwild_wildlist_share(p_player uuid, p_action text, p jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  ids bigint[];
  result jsonb;
begin
  if p_action = 'get' then
    select jsonb_build_object('title', title, 'ids', observation_ids) into result
      from public.wildlist_snapshots where token = (p->>'token')::uuid;
    return result;
  end if;
  if p_player is null then raise exception 'Sign in to manage Wildlist links.'; end if;

  if p_action = 'share' then
    ids := array(select jsonb_array_elements_text(p->'ids')::bigint);
    insert into public.wildlist_snapshots(owner_id, title, observation_ids)
      values (p_player, p->>'title', ids)
      on conflict (owner_id, title, observation_ids) do nothing;
    select jsonb_build_object('token', token) into result from public.wildlist_snapshots
      where owner_id = p_player and title = p->>'title' and observation_ids = ids;
  elsif p_action = 'mine' then
    select jsonb_build_object('links', coalesce(jsonb_agg(jsonb_build_object(
      'token', token, 'title', title, 'count', cardinality(observation_ids), 'createdAt', created_at
    ) order by created_at desc), '[]'::jsonb)) into result
      from public.wildlist_snapshots where owner_id = p_player;
  elsif p_action = 'revoke' then
    delete from public.wildlist_snapshots
      where token = (p->>'token')::uuid and owner_id = p_player;
    return jsonb_build_object('removed', found);
  else
    raise exception 'Unknown Wildlist action.';
  end if;
  return result;
end;
$$;
revoke all on function public.gridwild_wildlist_share(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gridwild_wildlist_share(uuid,text,jsonb) to service_role;
