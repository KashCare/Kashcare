-- Assessment library, part 2 of 2.
--
-- Additive and re-runnable. Adds:
--   * library details on each scale version: short name, what it measures, a
--     description, the source it was taken from, the licence position as the
--     publisher states it, when that was legally reviewed (null = not yet),
--     and when the version was retired
--   * flag_items: items the clinician is told about when answered at or above
--     a value (PHQ-9 item 9). A neutral notice only; nothing else happens.
--   * reverse-scored items in the scoring configuration ("reverse": [3, 5])
--   * a check that every scale definition is well formed
--   * a version that has results can't have its items or scoring changed:
--     results stay reproducible, and a change needs a new version
--   * a retired version can't be used for new results
--   * the Rosenberg Self-Esteem Scale, as published by the University of
--     Maryland, scored as a total only (the publisher states no cut-offs)
--   * list_client_assessments: a client's results across episodes; every
--     result returned is logged as a read
--
-- Scoring stays in the database (score_assessment_result); nothing upstream
-- computes a score.

-- ---------------------------------------------------------------------------
-- Library details
-- ---------------------------------------------------------------------------
alter table kashcare.assessments
  add column if not exists short_name text
    check (short_name is null or char_length(btrim(short_name)) between 2 and 40),
  add column if not exists measures text
    check (measures is null or char_length(btrim(measures)) between 2 and 80),
  add column if not exists description text
    check (description is null or char_length(description) <= 800),
  add column if not exists source_citation text
    check (source_citation is null or char_length(source_citation) <= 600),
  add column if not exists source_url text
    check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 300)),
  add column if not exists licence_note text
    check (licence_note is null or char_length(licence_note) <= 800),
  add column if not exists licence_reviewed_at timestamptz,
  add column if not exists flag_items jsonb not null default '[]'::jsonb,
  add column if not exists retired_at timestamptz;

comment on column kashcare.assessments.licence_note is
  'The licence position as the publisher states it, with where it was read. Not legal advice.';
comment on column kashcare.assessments.licence_reviewed_at is
  'When a lawyer confirmed the scale may be used in KashCare. Null means not yet reviewed.';
comment on column kashcare.assessments.flag_items is
  '[{"item": 9, "atLeast": 1}]: 1-based item numbers the clinician is told about when the raw answer is at or above atLeast.';

-- ---------------------------------------------------------------------------
-- Every definition must be well formed
-- ---------------------------------------------------------------------------
--   items:   [{"id": "q1", "text": "..."}, ...]
--   scoring: {"min": 0, "max": 3, "stem": "...",
--             "options": [{"value": 0, "label": "..."}, ...],
--             "reverse": [3, 5],                       (optional)
--             "bands": [{"min": 0, "max": 4, "label": "..."}, ...]}  (optional)
create or replace function kashcare_private.check_assessment_definition()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_count integer := jsonb_array_length(new.items);
  v_min integer;
  v_max integer;
  v_entry jsonb;
begin
  if exists (
    select 1 from jsonb_array_elements(new.items) i
    where jsonb_typeof(i) <> 'object'
       or jsonb_typeof(i -> 'id') <> 'string'
       or jsonb_typeof(i -> 'text') <> 'string'
       or char_length(btrim(i ->> 'text')) not between 1 and 500
  ) or (select count(distinct i ->> 'id') from jsonb_array_elements(new.items) i) <> v_count then
    raise exception 'assessment_items_invalid' using errcode = '23514';
  end if;

  if jsonb_typeof(new.scoring -> 'min') is distinct from 'number'
     or jsonb_typeof(new.scoring -> 'max') is distinct from 'number' then
    raise exception 'assessment_scoring_invalid' using errcode = '23514';
  end if;
  v_min := (new.scoring ->> 'min')::integer;
  v_max := (new.scoring ->> 'max')::integer;
  if v_min < 0 or v_max <= v_min or v_max - v_min > 10 then
    raise exception 'assessment_scoring_invalid' using errcode = '23514';
  end if;

  -- One option per value from min to max, each with a label.
  if jsonb_typeof(new.scoring -> 'options') is distinct from 'array'
     or jsonb_array_length(new.scoring -> 'options') <> v_max - v_min + 1
     or exists (
       select 1 from jsonb_array_elements(new.scoring -> 'options') o
       where jsonb_typeof(o -> 'value') <> 'number'
          or (o ->> 'value')::numeric not between v_min and v_max
          or (o ->> 'value')::numeric <> trunc((o ->> 'value')::numeric)
          or jsonb_typeof(o -> 'label') <> 'string'
          or char_length(btrim(o ->> 'label')) not between 1 and 80
     )
     or (select count(distinct (o ->> 'value')::integer) from jsonb_array_elements(new.scoring -> 'options') o) <> v_max - v_min + 1 then
    raise exception 'assessment_options_invalid' using errcode = '23514';
  end if;

  if new.scoring ? 'reverse' then
    if jsonb_typeof(new.scoring -> 'reverse') <> 'array' or exists (
      select 1 from jsonb_array_elements(new.scoring -> 'reverse') r
      where jsonb_typeof(r) <> 'number' or (r #>> '{}')::numeric <> trunc((r #>> '{}')::numeric)
         or (r #>> '{}')::integer not between 1 and v_count
    ) then
      raise exception 'assessment_reverse_invalid' using errcode = '23514';
    end if;
  end if;

  if new.scoring ? 'bands' then
    if jsonb_typeof(new.scoring -> 'bands') <> 'array' then
      raise exception 'assessment_bands_invalid' using errcode = '23514';
    end if;
    for v_entry in select value from jsonb_array_elements(new.scoring -> 'bands') loop
      if jsonb_typeof(v_entry -> 'min') <> 'number' or jsonb_typeof(v_entry -> 'max') <> 'number'
         or (v_entry ->> 'min')::integer > (v_entry ->> 'max')::integer
         or jsonb_typeof(v_entry -> 'label') <> 'string' then
        raise exception 'assessment_bands_invalid' using errcode = '23514';
      end if;
    end loop;
  end if;

  if jsonb_typeof(new.flag_items) <> 'array' or exists (
    select 1 from jsonb_array_elements(new.flag_items) f
    where jsonb_typeof(f -> 'item') <> 'number' or jsonb_typeof(f -> 'atLeast') <> 'number'
       or (f ->> 'item')::integer not between 1 and v_count
       or (f ->> 'atLeast')::integer not between v_min and v_max
  ) then
    raise exception 'assessment_flags_invalid' using errcode = '23514';
  end if;

  return new;
end
$$;

-- A version with results keeps its items and scoring. Library details
-- (description, source, licence note, retirement) can still change.
create or replace function kashcare_private.guard_assessment_in_use()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.items, new.scoring, new.version, new.code, new.type, new.tenant_id)
     is distinct from (old.items, old.scoring, old.version, old.code, old.type, old.tenant_id)
     and exists (select 1 from kashcare.assessment_results r where r.assessment_id = old.id) then
    raise exception 'assessment_in_use' using errcode = '42501';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Scoring (replaces the Step 1 version: same rules, error messages and
-- trigger, plus reverse-scored items and retired versions)
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.score_assessment_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_items jsonb;
  v_scoring jsonb;
  v_tenant uuid;
  v_retired timestamptz;
  v_reverse jsonb;
  v_min integer;
  v_max integer;
  v_total integer := 0;
  v_value integer;
  v_answer jsonb;
  v_position bigint;
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['deleted_at', 'deleted_by', 'delete_reason', 'updated_at'])
       <> (to_jsonb(old) - array['deleted_at', 'deleted_by', 'delete_reason', 'updated_at']) then
      raise exception 'assessment results cannot be edited; delete and re-enter instead' using errcode = '42501';
    end if;
    return new;
  end if;

  select a.items, a.scoring, a.tenant_id, a.retired_at into v_items, v_scoring, v_tenant, v_retired
  from kashcare.assessments a where a.id = new.assessment_id;

  if not found or (v_tenant is not null and v_tenant <> new.tenant_id) then
    raise exception 'assessment is not available to this practice' using errcode = '23514';
  end if;
  if v_retired is not null then
    raise exception 'assessment_retired' using errcode = '22023';
  end if;

  if jsonb_typeof(new.answers) <> 'array' or jsonb_array_length(new.answers) <> jsonb_array_length(v_items) then
    raise exception 'every item must be answered' using errcode = '22023';
  end if;

  v_min := coalesce((v_scoring ->> 'min')::integer, 0);
  v_max := (v_scoring ->> 'max')::integer;
  v_reverse := case when jsonb_typeof(v_scoring -> 'reverse') = 'array' then v_scoring -> 'reverse' else '[]'::jsonb end;

  for v_answer, v_position in select value, ordinality from jsonb_array_elements(new.answers) with ordinality loop
    if jsonb_typeof(v_answer) <> 'number'
       or (v_answer #>> '{}')::numeric <> trunc((v_answer #>> '{}')::numeric)
       or (v_answer #>> '{}')::numeric < v_min
       or (v_max is not null and (v_answer #>> '{}')::numeric > v_max) then
      raise exception 'answer out of range' using errcode = '22023';
    end if;
    v_value := (v_answer #>> '{}')::integer;
    -- Answers are stored as given; reverse-scored items count from the other end.
    if v_reverse @> to_jsonb(v_position::integer) then
      v_value := v_min + v_max - v_value;
    end if;
    v_total := v_total + v_value;
  end loop;

  new.total_score := v_total;
  new.severity_band := (
    select b ->> 'label'
    from jsonb_array_elements(coalesce(v_scoring -> 'bands', '[]'::jsonb)) b
    where v_total between (b ->> 'min')::integer and (b ->> 'max')::integer
    limit 1
  );
  new.administered_by := coalesce(auth.uid(), new.administered_by);
  if new.administered_by is null
     or not kashcare_private.is_active_clinician(new.tenant_id, new.administered_by) then
    raise exception 'assessments must be administered by an active clinician' using errcode = '23514';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Built-in scales: library details, then Rosenberg
-- ---------------------------------------------------------------------------
update kashcare.assessments set
  short_name = 'PHQ-9',
  measures = 'Depression symptoms',
  description = 'Nine items about the last two weeks, each answered from "Not at all" to "Nearly every day". Total 0 to 27, with the severity bands published by its authors.',
  source_citation = 'Kroenke K, Spitzer RL, Williams JBW. The PHQ-9: validity of a brief depression severity measure. J Gen Intern Med. 2001;16(9):606-613.',
  source_url = 'https://www.phqscreeners.com/',
  licence_note = 'Publisher terms (phqscreeners.com/terms, read 2026-12-17): content on the site "is free for download and use as stated within the PHQ Screeners site". Commercial use and translations are not addressed there. Needs legal review.',
  flag_items = '[{"item": 9, "atLeast": 1}]'::jsonb
where id = '00000000-0000-4000-8000-000000000009';

update kashcare.assessments set
  short_name = 'GAD-7',
  measures = 'Anxiety symptoms',
  description = 'Seven items about the last two weeks, each answered from "Not at all" to "Nearly every day". Total 0 to 21, with the severity bands published by its authors.',
  source_citation = 'Spitzer RL, Kroenke K, Williams JBW, Löwe B. A brief measure for assessing generalized anxiety disorder: the GAD-7. Arch Intern Med. 2006;166(10):1092-1097.',
  source_url = 'https://www.phqscreeners.com/',
  licence_note = 'Publisher terms (phqscreeners.com/terms, read 2026-12-17): content on the site "is free for download and use as stated within the PHQ Screeners site". Commercial use and translations are not addressed there. Needs legal review.'
where id = '00000000-0000-4000-8000-000000000007';

-- Items, order, response labels, values and reversed items exactly as the
-- University of Maryland publishes them (socy.umd.edu, read 2026-12-17).
-- The instructions are adapted for a screen: "choose" instead of "circle SA".
insert into kashcare.assessments (
  id, tenant_id, type, code, name, version, items, scoring,
  short_name, measures, description, source_citation, source_url, licence_note
)
values (
  '00000000-0000-4000-8000-000000000010', null, 'standard', 'rses',
  'Rosenberg Self-Esteem Scale', 1,
  '[
    {"id": "q1",  "text": "I feel that I''m a person of worth, at least on an equal plane with others."},
    {"id": "q2",  "text": "I feel that I have a number of good qualities."},
    {"id": "q3",  "text": "All in all, I am inclined to feel that I am a failure."},
    {"id": "q4",  "text": "I am able to do things as well as most other people."},
    {"id": "q5",  "text": "I feel I do not have much to be proud of."},
    {"id": "q6",  "text": "I take a positive attitude toward myself."},
    {"id": "q7",  "text": "On the whole, I am satisfied with myself."},
    {"id": "q8",  "text": "I wish I could have more respect for myself."},
    {"id": "q9",  "text": "I certainly feel useless at times."},
    {"id": "q10", "text": "At times I think I am no good at all."}
  ]'::jsonb,
  '{
    "min": 0, "max": 3,
    "stem": "Below is a list of statements dealing with your general feelings about yourself. If you strongly agree, choose Strongly agree. If you agree with the statement, choose Agree. If you disagree, choose Disagree. If you strongly disagree, choose Strongly disagree.",
    "options": [
      {"value": 3, "label": "Strongly agree"},
      {"value": 2, "label": "Agree"},
      {"value": 1, "label": "Disagree"},
      {"value": 0, "label": "Strongly disagree"}
    ],
    "reverse": [3, 5, 8, 9, 10]
  }'::jsonb,
  'Rosenberg',
  'Self-esteem',
  'Ten statements answered from "Strongly agree" to "Strongly disagree". Total 0 to 30; a higher total means higher self-esteem. The publisher states there are no cut-off points, so KashCare shows the total only. Instructions adapted for on-screen use.',
  'Rosenberg M. Society and the Adolescent Self-Image. Princeton, NJ: Princeton University Press; 1965.',
  'https://socy.umd.edu/about-us/using-rosenberg-self-esteem-scale',
  'The University of Maryland, home of the scale, publishes the items and scoring but states no permission or licence terms (socy.umd.edu, read 2026-12-17). Needs legal review.'
)
on conflict (id) do nothing;

-- Triggers go on after the built-in rows are updated, so re-running this
-- migration never trips them.
drop trigger if exists check_assessment_definition on kashcare.assessments;
create trigger check_assessment_definition before insert or update on kashcare.assessments
  for each row execute function kashcare_private.check_assessment_definition();

drop trigger if exists guard_assessment_in_use on kashcare.assessments;
create trigger guard_assessment_in_use before update on kashcare.assessments
  for each row execute function kashcare_private.guard_assessment_in_use();

-- ---------------------------------------------------------------------------
-- A client's results across episodes, newest first
-- ---------------------------------------------------------------------------
-- Only results on episodes the caller is assigned to are returned, as with
-- list_episode_assessments. p_result narrows it to one result. Every result
-- returned is logged as a read. flagged_items lists the flag_items whose raw
-- answer met the threshold.
create or replace function kashcare.list_client_assessments(p_tenant uuid, p_client uuid, p_result uuid default null)
returns table (
  id uuid,
  assessment_id uuid,
  code text,
  name text,
  short_name text,
  total_score integer,
  min_score integer,
  max_score integer,
  severity_band text,
  answers jsonb,
  flagged_items integer[],
  administered_at timestamptz,
  administered_by uuid,
  administered_by_name text,
  episode_id uuid,
  session_id uuid
)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  r record;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c
  where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  for r in
    select ar.id as result_id, ar.assessment_id as definition_id, a.code as scale_code, a.name as scale_name,
           a.short_name as scale_short_name, ar.total_score as total,
           jsonb_array_length(a.items) * coalesce((a.scoring ->> 'min')::integer, 0) as lowest,
           jsonb_array_length(a.items) * coalesce((a.scoring ->> 'max')::integer, 0) as highest,
           ar.severity_band as band, ar.answers as given,
           array(
             select (f ->> 'item')::integer
             from jsonb_array_elements(a.flag_items) f
             where jsonb_typeof(ar.answers -> ((f ->> 'item')::integer - 1)) = 'number'
               and (ar.answers ->> ((f ->> 'item')::integer - 1))::integer >= (f ->> 'atLeast')::integer
             order by 1
           ) as flagged,
           ar.administered_at as given_at, ar.administered_by as given_by, p.full_name as given_by_name,
           ar.episode_id as result_episode, ar.session_id as result_session, ar.tenant_id as result_tenant
    from kashcare.assessment_results ar
    join kashcare.assessments a on a.id = ar.assessment_id
    left join kashcare.profiles p on p.id = ar.administered_by
    where ar.tenant_id = v_client.tenant_id and ar.client_id = v_client.id and ar.deleted_at is null
      and (p_result is null or ar.id = p_result)
      and kashcare_private.assigned_to_episode(ar.tenant_id, ar.episode_id)
    order by ar.administered_at desc, ar.created_at desc
  loop
    perform kashcare_private.log_event(r.result_tenant, 'read', 'assessment_results', r.result_id);
    id := r.result_id; assessment_id := r.definition_id; code := r.scale_code; name := r.scale_name;
    short_name := r.scale_short_name; total_score := r.total; min_score := r.lowest; max_score := r.highest;
    severity_band := r.band; answers := r.given; flagged_items := r.flagged;
    administered_at := r.given_at; administered_by := r.given_by; administered_by_name := r.given_by_name;
    episode_id := r.result_episode; session_id := r.result_session;
    return next;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.check_assessment_definition(),
  kashcare_private.guard_assessment_in_use()
from public, anon, authenticated;

revoke all on function kashcare.list_client_assessments(uuid, uuid, uuid) from public, anon;
grant execute on function kashcare.list_client_assessments(uuid, uuid, uuid) to authenticated, service_role;
