-- Scores are checked by the authenticated Netlify function. Each player
-- keeps at most one row per lesson, even after retries and offline replays.
create table if not exists public.gridwild_lesson_bests (
  player_id uuid not null references public.gridwild_accounts(player_id) on delete cascade,
  lesson_id text not null,
  correct integer not null,
  questions integer not null check (questions between 1 and 32),
  missed integer[] not null,
  completed_at timestamptz not null default now(),
  primary key (player_id, lesson_id),
  check (correct between 0 and questions and cardinality(missed) = questions - correct)
);
alter table public.gridwild_lesson_bests enable row level security;
revoke all on public.gridwild_lesson_bests from public, anon, authenticated;
grant select, insert, update on public.gridwild_lesson_bests to service_role;

-- A goal is a genus, even when it features in more than one lesson.
-- Sightings and discovery state stay on the player's device.
create table if not exists public.gridwild_field_goals (
  player_id uuid not null,
  genus text not null,
  lesson_id text not null,
  primary key (player_id, genus),
  foreign key (player_id, lesson_id) references public.gridwild_lesson_bests(player_id, lesson_id) on delete cascade
);
alter table public.gridwild_field_goals enable row level security;
revoke all on public.gridwild_field_goals from public, anon, authenticated;
grant select, insert, delete on public.gridwild_field_goals to service_role;

create or replace function public.gridwild_sync_lessons(p_player uuid, p_scores jsonb, p_goals jsonb default '[]'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  -- Serialize changes from multiple devices belonging to the same player.
  perform pg_advisory_xact_lock(hashtextextended(p_player::text, 0));
  insert into public.gridwild_lesson_bests as saved (player_id, lesson_id, correct, questions, missed)
    select p_player, lesson_id, correct, questions, missed
    from jsonb_to_recordset(p_scores) as score(lesson_id text, correct integer, questions integer, missed integer[])
    order by lesson_id
  on conflict (player_id, lesson_id) do update
    set correct = excluded.correct, missed = excluded.missed, completed_at = now()
    where saved.questions = excluded.questions and saved.correct < excluded.correct;

  delete from public.gridwild_field_goals g
    using jsonb_to_recordset(p_goals) as change(genus text, active boolean)
    where g.player_id=p_player and g.genus=change.genus and not change.active;

  insert into public.gridwild_field_goals(player_id, genus, lesson_id)
    select p_player, change.genus, change.lesson_id
    from jsonb_to_recordset(p_goals) as change(genus text, lesson_id text, active boolean)
    join public.gridwild_lesson_bests b on b.player_id=p_player and b.lesson_id=change.lesson_id
    where change.active and b.correct=b.questions
    on conflict (player_id, genus) do nothing;

  return jsonb_build_object(
    'scores', coalesce((select jsonb_agg(to_jsonb(b) - 'player_id')
      from public.gridwild_lesson_bests b where b.player_id=p_player),'[]'::jsonb),
    'goals', coalesce((select jsonb_object_agg(g.genus, g.lesson_id)
      from public.gridwild_field_goals g where g.player_id=p_player),'{}'::jsonb));
end;
$$;
revoke execute on function public.gridwild_sync_lessons(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.gridwild_sync_lessons(uuid,jsonb,jsonb) to service_role;
