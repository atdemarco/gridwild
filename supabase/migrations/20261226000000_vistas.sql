-- GridWild uses its own account sessions. Only the verified Netlify service
-- can call this function or read objects. No public URLs or signed URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('gridwild-vistas','gridwild-vistas',false,196608,array['image/jpeg'])
on conflict (id) do update set public=false, file_size_limit=196608, allowed_mime_types=array['image/jpeg'];

create table public.vistas (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.gridwild_accounts(player_id) on delete cascade,
  title text not null check (length(title) between 1 and 90),
  description text not null check (length(description)<=800),
  auto_description text not null check (length(auto_description)<=800),
  place_name text not null check (length(place_name)<=120),
  visibility text not null check (visibility in ('private','public')),
  view_state jsonb not null check ((view_state->>'version')::int=1 and pg_column_size(view_state)<8192),
  latitude double precision generated always as ((view_state->>'lat')::float8) stored not null,
  longitude double precision generated always as ((view_state->>'lng')::float8) stored not null,
  thumbnail_path text,
  source_vista_id uuid references public.vistas(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index vista_owner on public.vistas(player_id,created_at desc);
create index vista_recent on public.vistas(published_at desc) where visibility='public';
create index vista_location on public.vistas using gist (point(longitude,latitude)) where visibility='public';

create table public.vista_bookmarks (
  player_id uuid references public.gridwild_accounts(player_id) on delete cascade,
  vista_id uuid references public.vistas(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(player_id,vista_id)
);
create index vista_popularity on public.vista_bookmarks(vista_id);
create table public.vista_reports (
  player_id uuid references public.gridwild_accounts(player_id) on delete cascade,
  vista_id uuid references public.vistas(id) on delete cascade,
  reason text not null check(length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key(player_id,vista_id)
);
alter table public.vistas enable row level security;
alter table public.vista_bookmarks enable row level security;
alter table public.vista_reports enable row level security;
revoke all on public.vistas,public.vista_bookmarks,public.vista_reports from public,anon,authenticated;
grant select,insert,update,delete on public.vistas,public.vista_bookmarks,public.vista_reports to service_role;

create function public.gridwild_vistas(p_player uuid, p_action text, p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  vid uuid := (p->>'id')::uuid;
  scope text := p->>'scope';
  vis text := p->>'visibility';
  previous public.vistas;
  old_path text;
  result jsonb;
  x float8 := (p->>'lng')::float8;
  y float8 := (p->>'lat')::float8;
  west float8 := (p->>'west')::float8;
  east float8 := (p->>'east')::float8;
  south float8 := (p->>'south')::float8;
  north float8 := (p->>'north')::float8;
begin
  if p_action not in ('list','get','images') and p_player is null then raise exception 'Login required'; end if;
  if p_action='save' and vid is null then
    if p ? 'source' then
      select * into previous from public.vistas where id=(p->>'source')::uuid
        and (visibility='public' or player_id=p_player) for share;
      if not found or previous.updated_at<>(p->>'revision')::timestamptz then return null; end if;
      vis:='private';
    end if;
    insert into public.vistas(player_id,title,description,auto_description,place_name,visibility,view_state,
      thumbnail_path,source_vista_id,published_at)
    values(p_player,p->>'title',p->>'description',p->>'auto',p->>'place',vis,p->'view',p->>'path',
      case when previous.visibility='public' then previous.id end,
      case when vis='public' then now() end) returning id into vid;
  elsif p_action in ('save','delete') then
    select * into previous from public.vistas where id=vid and player_id=p_player for update;
    if not found or previous.updated_at is distinct from (p->>'revision')::timestamptz then return null; end if;
    if p_action='delete' then
      delete from public.vistas where id=vid;
      return jsonb_build_object('removed',previous.thumbnail_path);
    end if;
    if p ? 'path' then old_path:=previous.thumbnail_path; end if;
    update public.vistas set title=p->>'title',description=p->>'description',visibility=vis,
      auto_description=coalesce(p->>'auto',auto_description),place_name=coalesce(p->>'place',place_name),
      view_state=coalesce(p->'view',view_state),
      thumbnail_path=case when p ? 'path' then p->>'path' else thumbnail_path end,
      published_at=case when vis='public' then coalesce(published_at,now()) end,updated_at=now()
      where id=vid;
    if vis='private' then delete from public.vista_bookmarks where vista_id=vid; end if;
  elsif p_action in ('bookmark','report') then
    if p_action='bookmark' and not (p->>'active')::boolean then
      delete from public.vista_bookmarks where player_id=p_player and vista_id=vid;
      return '{}'::jsonb;
    end if;
    perform 1 from public.vistas where id=vid and visibility='public' and player_id<>p_player for share;
    if not found then return null; end if;
    if p_action='bookmark' then
      insert into public.vista_bookmarks(player_id,vista_id) values(p_player,vid) on conflict do nothing;
    else
      insert into public.vista_reports(player_id,vista_id,reason) values(p_player,vid,p->>'reason')
      on conflict(player_id,vista_id) do update set reason=excluded.reason,created_at=now();
    end if;
    return '{}'::jsonb;
  elsif p_action='images' then
    return jsonb_build_object('paths',coalesce((select jsonb_object_agg(id,thumbnail_path)
      from public.vistas where id in (select value::uuid from jsonb_array_elements_text(p->'ids'))
      and (visibility='public' or player_id=p_player) and thumbnail_path is not null),'{}'::jsonb));
  elsif p_action not in ('list','get') then raise exception 'Unknown action';
  end if;

  select coalesce(jsonb_agg(to_jsonb(rowdata)),'[]'::jsonb) into result from (
    select v.id,v.player_id,coalesce(nullif(a.display_name,''),'Explorer') as creator,
      a.archetype,a.color,
      v.title,v.description,v.auto_description,v.visibility,v.place_name,v.view_state,v.created_at,v.updated_at,
      v.thumbnail_path is not null as preview,b.vista_id is not null as bookmarked,
      (select c.display_name from public.vistas s join public.players c on c.id=s.player_id
       where s.id=v.source_vista_id and s.visibility='public') as credit,
      case when scope='popular' then (select count(*) from public.vista_bookmarks m where m.vista_id=v.id) end as saves,
      case when scope='nearby' then sin(radians(v.latitude-y)/2)^2+
        cos(radians(y))*cos(radians(v.latitude))*sin(radians(v.longitude-x)/2)^2 end as distance
    from public.vistas v join public.players a on a.id=v.player_id
    left join public.vista_bookmarks b on b.vista_id=v.id and b.player_id=p_player
    where (v.visibility='public' or v.player_id=p_player) and
      case when p_action<>'list' then v.id=vid
        when scope='mine' then v.player_id=p_player
        when scope='bookmarks' then b.vista_id is not null
        else v.visibility='public' end
      and (scope is distinct from 'area' or
        (west<=east and point(v.longitude,v.latitude) <@ box(point(west,south),point(east,north))) or
        (west>east and v.latitude between south and north and (v.longitude>=west or v.longitude<=east)))
    order by distance asc,saves desc,
      case when scope='mine' then v.created_at when scope='bookmarks' then b.created_at else v.published_at end desc,v.id
    limit 13 offset least(100000,greatest(0,coalesce((p->>'offset')::int,0)))
  ) rowdata;
  if p_action<>'list' and jsonb_array_length(result)=0 then return null; end if;
  return jsonb_build_object('items',result,'removed',old_path);
end;
$$;
revoke all on function public.gridwild_vistas(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.gridwild_vistas(uuid,text,jsonb) to service_role;
