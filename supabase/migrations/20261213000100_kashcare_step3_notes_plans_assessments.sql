-- KashCare Phase 1, Step 3: session notes, treatment plans and assessments.
--
-- Additive and re-runnable. Adds:
--   * closed episodes are read-only: no new notes (except amendments to
--     signed notes), plans, goals or assessment results
--   * at most one primary note per client per session, and one active
--     treatment plan per episode (partial unique indexes; droppable)
--   * sign_note also refuses empty notes and records the goals a note
--     addresses (content.goalIds) as note_goal_links, at signing time only
--   * read functions: note summaries (no clinical text, not logged), note
--     amendments, session choices for a new note, the treatment plan and
--     assessment results (clinical; every record returned is logged as a read)
--
-- No columns or tables are added or dropped.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True when any top-level text field of a note holds something other than spaces.
create or replace function kashcare_private.note_has_text(p_content jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select exists (
    select 1 from jsonb_each(coalesce(p_content, '{}'::jsonb)) e
    where jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') <> ''
  )
$$;

-- Closed episodes are read-only. A signed note can still be amended: that is
-- how a late correction is recorded without changing the original.
create or replace function kashcare_private.guard_open_episode()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_episode uuid;
  v_status kashcare.episode_status;
begin
  if tg_table_name = 'treatment_goals' then
    select p.episode_id into v_episode from kashcare.treatment_plans p where p.tenant_id = new.tenant_id and p.id = new.plan_id;
  else
    v_episode := new.episode_id;
  end if;

  -- (Nested: PL/pgSQL may evaluate both sides of an AND, and only notes have amends_note_id.)
  if tg_table_name = 'notes' then
    if new.amends_note_id is not null then
      return new;
    end if;
  end if;

  select e.status into v_status from kashcare.episodes e where e.tenant_id = new.tenant_id and e.id = v_episode;
  if v_status = 'closed' then
    raise exception 'episode_closed: this episode is closed and read-only' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_open_episode on kashcare.notes;
create trigger guard_open_episode before insert on kashcare.notes
  for each row execute function kashcare_private.guard_open_episode();

drop trigger if exists guard_open_episode on kashcare.treatment_plans;
create trigger guard_open_episode before insert or update on kashcare.treatment_plans
  for each row execute function kashcare_private.guard_open_episode();

drop trigger if exists guard_open_episode on kashcare.treatment_goals;
create trigger guard_open_episode before insert or update on kashcare.treatment_goals
  for each row execute function kashcare_private.guard_open_episode();

drop trigger if exists guard_open_episode on kashcare.assessment_results;
create trigger guard_open_episode before insert on kashcare.assessment_results
  for each row execute function kashcare_private.guard_open_episode();

-- ---------------------------------------------------------------------------
-- Uniqueness rules
-- ---------------------------------------------------------------------------

-- One primary note per client per session. Intakes and amendments sit alongside it.
create unique index if not exists notes_one_per_session_client
  on kashcare.notes (tenant_id, session_id, client_id)
  where session_id is not null and amends_note_id is null and deleted_at is null and template <> 'intake';

-- One active treatment plan per episode; archived plans are kept as history.
create unique index if not exists treatment_plans_one_active
  on kashcare.treatment_plans (tenant_id, episode_id)
  where status = 'active' and deleted_at is null;

-- ---------------------------------------------------------------------------
-- Sign and lock a note (replaces the Step 1 version; same signature).
-- ---------------------------------------------------------------------------
create or replace function kashcare.sign_note(p_note uuid)
returns timestamptz
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_note kashcare.notes;
  v_signed_at timestamptz := now();
  v_goal_ids jsonb;
  v_goal uuid;
begin
  select * into v_note from kashcare.notes n where n.id = p_note and n.deleted_at is null for update;

  if not found or v_note.author_id <> v_user or not kashcare_private.is_clinician(v_note.tenant_id) then
    raise exception 'not_found_or_forbidden' using errcode = '42501';
  end if;
  if v_note.status = 'signed' then
    raise exception 'note_already_signed' using errcode = '22023';
  end if;
  if not kashcare_private.note_has_text(v_note.content) then
    raise exception 'note_empty' using errcode = '22023';
  end if;

  -- Goals the note addresses: must belong to a plan on the same episode.
  v_goal_ids := case when jsonb_typeof(v_note.content -> 'goalIds') = 'array' then v_note.content -> 'goalIds' else '[]'::jsonb end;
  for v_goal in select distinct (g #>> '{}')::uuid from jsonb_array_elements(v_goal_ids) g loop
    if not exists (
      select 1
      from kashcare.treatment_goals tg
      join kashcare.treatment_plans tp on tp.tenant_id = tg.tenant_id and tp.id = tg.plan_id
      where tg.tenant_id = v_note.tenant_id and tg.id = v_goal
        and tp.episode_id = v_note.episode_id
        and tg.deleted_at is null and tp.deleted_at is null
    ) then
      raise exception 'goal_not_in_episode' using errcode = '23514';
    end if;
    insert into kashcare.note_goal_links (tenant_id, note_id, goal_id)
    values (v_note.tenant_id, v_note.id, v_goal)
    on conflict (note_id, goal_id) do nothing;
  end loop;

  update kashcare.notes
     set status = 'signed', signed_at = v_signed_at, signed_by = v_user
   where id = p_note;

  return v_signed_at;
end
$$;

-- ---------------------------------------------------------------------------
-- Notes: listing, amendments, session choices
-- ---------------------------------------------------------------------------

-- Note metadata for an episode. No clinical text, so reads are not logged.
create or replace function kashcare.list_note_summaries(p_episode uuid)
returns table (
  id uuid,
  template kashcare.note_template,
  status kashcare.note_status,
  author_id uuid,
  author_name text,
  session_id uuid,
  session_starts_at timestamptz,
  amends_note_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  signed_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
    select n.id, n.template, n.status, n.author_id, p.full_name, n.session_id, s.starts_at,
           n.amends_note_id, n.created_at, n.updated_at, n.signed_at
    from kashcare.notes n
    left join kashcare.profiles p on p.id = n.author_id
    left join kashcare.sessions s on s.tenant_id = n.tenant_id and s.id = n.session_id
    where n.tenant_id = v_episode.tenant_id and n.episode_id = v_episode.id and n.deleted_at is null
      and kashcare_private.can_read_note(n.tenant_id, n.episode_id, n.author_id)
    order by coalesce(s.starts_at, n.created_at) desc, n.created_at desc;
end
$$;

-- Amendments to a note, oldest first. Each one returned is logged as a read.
create or replace function kashcare.list_note_amendments(p_note uuid)
returns setof kashcare.notes
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_parent kashcare.notes;
  v_note kashcare.notes;
begin
  perform kashcare_private.require_user();
  select * into v_parent from kashcare.notes n where n.id = p_note and n.deleted_at is null;
  if not found or not kashcare_private.can_read_note(v_parent.tenant_id, v_parent.episode_id, v_parent.author_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  for v_note in
    select * from kashcare.notes n
    where n.tenant_id = v_parent.tenant_id and n.amends_note_id = v_parent.id and n.deleted_at is null
      and kashcare_private.can_read_note(n.tenant_id, n.episode_id, n.author_id)
    order by n.created_at
  loop
    perform kashcare_private.log_event(v_note.tenant_id, 'read', 'notes', v_note.id);
    return next v_note;
  end loop;
end
$$;

-- Sessions a new note for this episode could belong to: the client's sessions
-- from the last 60 days up to tomorrow, with the note already written for it.
create or replace function kashcare.note_session_options(p_episode uuid)
returns table (
  session_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  mode kashcare.session_mode,
  status kashcare.session_status,
  clinician_name text,
  note_id uuid
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.can_see_episode(v_episode.tenant_id, v_episode.id, v_episode.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  return query
    select s.id, s.starts_at, s.ends_at, s.mode, s.status, p.full_name,
           (select n.id from kashcare.notes n
             where n.tenant_id = s.tenant_id and n.session_id = s.id and n.client_id = v_episode.client_id
               and n.amends_note_id is null and n.deleted_at is null and n.template <> 'intake'
             limit 1)
    from kashcare.sessions s
    join kashcare.session_participants sp on sp.tenant_id = s.tenant_id and sp.session_id = s.id
    left join kashcare.profiles p on p.id = s.clinician_id
    where s.tenant_id = v_episode.tenant_id
      and sp.client_id = v_episode.client_id
      and (sp.episode_id is null or sp.episode_id = v_episode.id)
      and s.status in ('scheduled', 'completed', 'no_show')
      and s.starts_at >= now() - interval '60 days'
      and s.starts_at < now() + interval '1 day'
    order by s.starts_at desc;
end
$$;

-- ---------------------------------------------------------------------------
-- Treatment plan
-- ---------------------------------------------------------------------------

-- The episode's active plan (or, failing that, its most recent archived one)
-- with its goals, as JSON. Null when the episode has no plan. Logged as a read.
create or replace function kashcare.read_treatment_plan(p_episode uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
  v_plan kashcare.treatment_plans;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.assigned_to_episode(v_episode.tenant_id, v_episode.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select * into v_plan from kashcare.treatment_plans p
  where p.tenant_id = v_episode.tenant_id and p.episode_id = v_episode.id and p.deleted_at is null
  order by (p.status = 'active') desc, p.created_at desc
  limit 1;
  if not found then
    return null;
  end if;

  perform kashcare_private.log_event(v_plan.tenant_id, 'read', 'treatment_plans', v_plan.id);

  return jsonb_build_object(
    'id', v_plan.id,
    'status', v_plan.status,
    'reviewDate', v_plan.review_date,
    'createdAt', v_plan.created_at,
    'updatedAt', v_plan.updated_at,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id,
               'description', g.description,
               'interventions', g.interventions,
               'targetDate', g.target_date,
               'status', g.status,
               'progress', g.progress,
               'updatedAt', g.updated_at,
               'linkedNotes', (select count(*) from kashcare.note_goal_links l where l.tenant_id = g.tenant_id and l.goal_id = g.id)
             ) order by (g.status = 'active') desc, g.created_at)
      from kashcare.treatment_goals g
      where g.tenant_id = v_plan.tenant_id and g.plan_id = v_plan.id and g.deleted_at is null
    ), '[]'::jsonb)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Assessment results
-- ---------------------------------------------------------------------------

-- Results recorded on an episode, newest first. Each one returned is logged.
create or replace function kashcare.list_episode_assessments(p_episode uuid)
returns table (
  id uuid,
  assessment_id uuid,
  code text,
  name text,
  total_score integer,
  max_score integer,
  severity_band text,
  answers jsonb,
  administered_at timestamptz,
  administered_by uuid,
  administered_by_name text,
  session_id uuid
)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_episode kashcare.episodes;
  r record;
begin
  perform kashcare_private.require_user();
  select * into v_episode from kashcare.episodes e where e.id = p_episode and e.deleted_at is null;
  if not found or not kashcare_private.assigned_to_episode(v_episode.tenant_id, v_episode.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  for r in
    select ar.id, ar.assessment_id, a.code, a.name, ar.total_score,
           (jsonb_array_length(a.items) * coalesce((a.scoring ->> 'max')::integer, 0)) as max_score,
           ar.severity_band, ar.answers, ar.administered_at, ar.administered_by, p.full_name, ar.session_id, ar.tenant_id
    from kashcare.assessment_results ar
    join kashcare.assessments a on a.id = ar.assessment_id
    left join kashcare.profiles p on p.id = ar.administered_by
    where ar.tenant_id = v_episode.tenant_id and ar.episode_id = v_episode.id and ar.deleted_at is null
    order by ar.administered_at desc
  loop
    perform kashcare_private.log_event(r.tenant_id, 'read', 'assessment_results', r.id);
    id := r.id; assessment_id := r.assessment_id; code := r.code; name := r.name;
    total_score := r.total_score; max_score := r.max_score; severity_band := r.severity_band;
    answers := r.answers; administered_at := r.administered_at; administered_by := r.administered_by;
    administered_by_name := r.full_name; session_id := r.session_id;
    return next;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.note_has_text(jsonb),
  kashcare_private.guard_open_episode()
from public, anon, authenticated;

revoke all on function
  kashcare.sign_note(uuid),
  kashcare.list_note_summaries(uuid),
  kashcare.list_note_amendments(uuid),
  kashcare.note_session_options(uuid),
  kashcare.read_treatment_plan(uuid),
  kashcare.list_episode_assessments(uuid)
from public, anon;

grant execute on function
  kashcare.sign_note(uuid),
  kashcare.list_note_summaries(uuid),
  kashcare.list_note_amendments(uuid),
  kashcare.note_session_options(uuid),
  kashcare.read_treatment_plan(uuid),
  kashcare.list_episode_assessments(uuid)
to authenticated, service_role;
