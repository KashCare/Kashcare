-- KashCare Phase 1, migration 3 of 5: privileges and row-level security.
--
-- Deny by default:
--   * anon gets nothing in either schema
--   * authenticated gets only the table/column privileges granted below
--   * RLS is enabled AND forced on every table; no table has a DELETE grant
--   * clinical tables (episodes, assignments, notes, goal links, plans, goals,
--     assessment results, documents) grant SELECT on (id, tenant_id) only, so
--     their content can be read solely through the audited read_* functions
--
-- Every policy is scoped to the row's tenant through kashcare_private helpers,
-- which check the signed-in user's active membership in THAT tenant.

-- ---------------------------------------------------------------------------
-- Schema and default privileges
-- ---------------------------------------------------------------------------
grant usage on schema kashcare to authenticated, service_role;
grant usage on schema kashcare_private to authenticated, service_role;
revoke all on schema kashcare from anon;
revoke all on schema kashcare_private from anon;

revoke all on all tables in schema kashcare from public, anon, authenticated;
revoke all on all tables in schema kashcare_private from public, anon, authenticated;
revoke all on all sequences in schema kashcare from public, anon, authenticated;
revoke all on all functions in schema kashcare_private from public, anon, authenticated;

alter default privileges in schema kashcare revoke all on tables from public, anon, authenticated;
alter default privileges in schema kashcare revoke execute on functions from public, anon;
alter default privileges in schema kashcare_private revoke all on tables from public, anon, authenticated;
alter default privileges in schema kashcare_private revoke execute on functions from public, anon, authenticated;

-- The service role (seed script and tests only) bypasses RLS, but the
-- append-only and integrity triggers still apply to it.
grant all on all tables in schema kashcare to service_role;
grant all on all sequences in schema kashcare to service_role;
grant all on all tables in schema kashcare_private to service_role;

-- Helpers that RLS policies call (policies run with the caller's privileges).
-- roles_of, is_active_clinician, log_event and next_counter are deliberately
-- NOT granted: only definer functions and triggers use them.
grant execute on function
  kashcare_private.mfa_ok(),
  kashcare_private.my_roles(uuid),
  kashcare_private.has_role(uuid, kashcare.member_role[]),
  kashcare_private.is_staff(uuid),
  kashcare_private.is_clinician(uuid),
  kashcare_private.is_front_office(uuid),
  kashcare_private.is_billing(uuid),
  kashcare_private.is_admin(uuid),
  kashcare_private.shares_tenant(uuid),
  kashcare_private.assigned_to_episode(uuid, uuid),
  kashcare_private.on_care_team(uuid, uuid),
  kashcare_private.can_see_client(uuid, uuid, uuid),
  kashcare_private.can_see_episode(uuid, uuid, uuid),
  kashcare_private.can_read_note(uuid, uuid, uuid),
  kashcare_private.note_assigned(uuid, uuid),
  kashcare_private.plan_assigned(uuid, uuid),
  kashcare_private.guardian_on_care_team(uuid, uuid),
  kashcare_private.session_visible_to_clinician(uuid, uuid),
  kashcare_private.invoice_on_care_team(uuid, uuid),
  kashcare_private.in_system_context()
to authenticated;

-- ---------------------------------------------------------------------------
-- Enable and force RLS everywhere; start from a clean slate of policies
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select n.nspname, c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('kashcare', 'kashcare_private') and c.relkind = 'r'
  loop
    execute format('alter table %I.%I enable row level security', r.nspname, r.relname);
    execute format('alter table %I.%I force row level security', r.nspname, r.relname);
  end loop;

  for r in
    select schemaname, tablename, policyname from pg_policies
    where schemaname in ('kashcare', 'kashcare_private')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------------
grant select on kashcare.tenants to authenticated;
grant update (name, slug, city, languages, default_session_minutes, default_fee_paise,
              timezone, gstin, legal_name, state_code)
  on kashcare.tenants to authenticated;

create policy tenants_select on kashcare.tenants for select to authenticated
  using (kashcare_private.is_staff(id));
create policy tenants_update on kashcare.tenants for update to authenticated
  using (kashcare_private.is_admin(id))
  with check (kashcare_private.is_admin(id));

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
grant select on kashcare.profiles to authenticated;
grant insert (id, full_name, phone) on kashcare.profiles to authenticated;
grant update (full_name, phone) on kashcare.profiles to authenticated;

create policy profiles_select on kashcare.profiles for select to authenticated
  using (id = auth.uid() or kashcare_private.shares_tenant(id));
create policy profiles_insert on kashcare.profiles for insert to authenticated
  with check (id = auth.uid());
create policy profiles_update on kashcare.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- tenant_memberships (created only by create_tenant / accept_invitation)
-- ---------------------------------------------------------------------------
grant select on kashcare.tenant_memberships to authenticated;
grant update (roles, status) on kashcare.tenant_memberships to authenticated;

create policy memberships_select on kashcare.tenant_memberships for select to authenticated
  using (user_id = auth.uid() or kashcare_private.is_staff(tenant_id));
create policy memberships_update on kashcare.tenant_memberships for update to authenticated
  using (kashcare_private.is_admin(tenant_id))
  with check (kashcare_private.is_admin(tenant_id));

-- ---------------------------------------------------------------------------
-- invitations (created by create_invitation; token_hash is never readable)
-- ---------------------------------------------------------------------------
grant select (id, tenant_id, email, roles, invited_by, expires_at, status,
              accepted_by, accepted_at, created_at, updated_at)
  on kashcare.invitations to authenticated;
grant update (status) on kashcare.invitations to authenticated;

create policy invitations_select on kashcare.invitations for select to authenticated
  using (kashcare_private.is_admin(tenant_id));
create policy invitations_revoke on kashcare.invitations for update to authenticated
  using (kashcare_private.is_admin(tenant_id))
  with check (kashcare_private.is_admin(tenant_id) and status = 'revoked');

-- ---------------------------------------------------------------------------
-- locations
-- ---------------------------------------------------------------------------
grant select on kashcare.locations to authenticated;
grant insert (id, tenant_id, name, address, city, is_virtual) on kashcare.locations to authenticated;
grant update (name, address, city, is_virtual, archived_at) on kashcare.locations to authenticated;

create policy locations_select on kashcare.locations for select to authenticated
  using (kashcare_private.is_staff(tenant_id));
create policy locations_insert on kashcare.locations for insert to authenticated
  with check (kashcare_private.is_admin(tenant_id));
create policy locations_update on kashcare.locations for update to authenticated
  using (kashcare_private.is_admin(tenant_id))
  with check (kashcare_private.is_admin(tenant_id));

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
grant select on kashcare.clients to authenticated;
grant insert (id, tenant_id, first_name, last_name, preferred_name, date_of_birth, gender,
              phone, email, preferred_language, referral_source, emergency_contact_name,
              emergency_contact_phone, emergency_contact_relation, status, primary_clinician_id)
  on kashcare.clients to authenticated;
grant update (first_name, last_name, preferred_name, date_of_birth, gender, phone, email,
              preferred_language, referral_source, emergency_contact_name,
              emergency_contact_phone, emergency_contact_relation, status,
              primary_clinician_id, closure_summary, archived_at, discharged_at)
  on kashcare.clients to authenticated;

create policy clients_select on kashcare.clients for select to authenticated
  using (deleted_at is null
         and kashcare_private.can_see_client(tenant_id, id, primary_clinician_id));
create policy clients_insert on kashcare.clients for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id)
              or (kashcare_private.is_clinician(tenant_id) and primary_clinician_id = auth.uid()));
create policy clients_update on kashcare.clients for update to authenticated
  using (deleted_at is null
         and kashcare_private.can_see_client(tenant_id, id, primary_clinician_id))
  with check (kashcare_private.can_see_client(tenant_id, id, primary_clinician_id));

-- ---------------------------------------------------------------------------
-- guardians and client_guardians
-- ---------------------------------------------------------------------------
grant select on kashcare.guardians to authenticated;
grant insert (id, tenant_id, full_name, phone, email) on kashcare.guardians to authenticated;
grant update (full_name, phone, email) on kashcare.guardians to authenticated;

create policy guardians_select on kashcare.guardians for select to authenticated
  using (deleted_at is null and (
    kashcare_private.is_front_office(tenant_id)
    or (kashcare_private.is_clinician(tenant_id) and created_by = auth.uid())
    or kashcare_private.guardian_on_care_team(tenant_id, id)));
create policy guardians_insert on kashcare.guardians for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.is_clinician(tenant_id));
create policy guardians_update on kashcare.guardians for update to authenticated
  using (deleted_at is null and (
    kashcare_private.is_front_office(tenant_id)
    or (kashcare_private.is_clinician(tenant_id) and created_by = auth.uid())
    or kashcare_private.guardian_on_care_team(tenant_id, id)))
  with check (kashcare_private.is_staff(tenant_id));

grant select on kashcare.client_guardians to authenticated;
grant insert (id, tenant_id, client_id, guardian_id, relationship, has_legal_authority)
  on kashcare.client_guardians to authenticated;
grant update (relationship, has_legal_authority) on kashcare.client_guardians to authenticated;

create policy client_guardians_select on kashcare.client_guardians for select to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
create policy client_guardians_insert on kashcare.client_guardians for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
create policy client_guardians_update on kashcare.client_guardians for update to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id))
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));

-- ---------------------------------------------------------------------------
-- episodes and episode_assignments (clinical)
-- ---------------------------------------------------------------------------
grant select (id, tenant_id) on kashcare.episodes to authenticated;
grant insert (id, tenant_id, client_id, primary_clinician_id, start_date, presenting_concern)
  on kashcare.episodes to authenticated;
grant update (presenting_concern, start_date) on kashcare.episodes to authenticated;

create policy episodes_select on kashcare.episodes for select to authenticated
  using (deleted_at is null and kashcare_private.can_see_episode(tenant_id, id, primary_clinician_id));
create policy episodes_insert on kashcare.episodes for insert to authenticated
  with check (kashcare_private.is_clinician(tenant_id)
              and primary_clinician_id = auth.uid()
              and kashcare_private.on_care_team(tenant_id, client_id));
create policy episodes_update on kashcare.episodes for update to authenticated
  using (deleted_at is null and kashcare_private.assigned_to_episode(tenant_id, id))
  with check (kashcare_private.assigned_to_episode(tenant_id, id));

grant select (id, tenant_id) on kashcare.episode_assignments to authenticated;

create policy episode_assignments_select on kashcare.episode_assignments for select to authenticated
  using (kashcare_private.assigned_to_episode(tenant_id, episode_id));

-- ---------------------------------------------------------------------------
-- sessions and participants (scheduling; not clinical content)
-- ---------------------------------------------------------------------------
grant select on kashcare.sessions to authenticated;
grant insert (id, tenant_id, clinician_id, location_id, starts_at, ends_at, kind, mode, status,
              series_id, recurrence_rule, fee_paise)
  on kashcare.sessions to authenticated;
grant update (clinician_id, location_id, starts_at, ends_at, mode, status, fee_paise,
              recurrence_rule, cancelled_at, cancel_reason)
  on kashcare.sessions to authenticated;

create policy sessions_select on kashcare.sessions for select to authenticated
  using (kashcare_private.is_front_office(tenant_id)
         or (kashcare_private.is_clinician(tenant_id) and clinician_id = auth.uid())
         or kashcare_private.session_visible_to_clinician(tenant_id, id));
create policy sessions_insert on kashcare.sessions for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id)
              or (kashcare_private.is_clinician(tenant_id) and clinician_id = auth.uid()));
create policy sessions_update on kashcare.sessions for update to authenticated
  using (kashcare_private.is_front_office(tenant_id)
         or (kashcare_private.is_clinician(tenant_id) and clinician_id = auth.uid())
         or kashcare_private.session_visible_to_clinician(tenant_id, id))
  with check (kashcare_private.is_front_office(tenant_id)
              or (kashcare_private.is_clinician(tenant_id) and clinician_id = auth.uid())
              or kashcare_private.session_visible_to_clinician(tenant_id, id));

grant select on kashcare.session_participants to authenticated;
grant insert (id, tenant_id, session_id, client_id, episode_id, attendance)
  on kashcare.session_participants to authenticated;
grant update (attendance, episode_id) on kashcare.session_participants to authenticated;

create policy participants_select on kashcare.session_participants for select to authenticated
  using (kashcare_private.is_front_office(tenant_id)
         or kashcare_private.on_care_team(tenant_id, client_id)
         or kashcare_private.session_visible_to_clinician(tenant_id, session_id));
create policy participants_insert on kashcare.session_participants for insert to authenticated
  with check (kashcare_private.is_front_office(tenant_id)
              or (kashcare_private.on_care_team(tenant_id, client_id)
                  and kashcare_private.session_visible_to_clinician(tenant_id, session_id)));
create policy participants_update on kashcare.session_participants for update to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id))
  with check (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));

-- ---------------------------------------------------------------------------
-- notes and note_goal_links (clinical)
-- ---------------------------------------------------------------------------
grant select (id, tenant_id) on kashcare.notes to authenticated;
grant insert (id, tenant_id, client_id, episode_id, session_id, author_id, template, content, amends_note_id)
  on kashcare.notes to authenticated;
grant update (template, content, session_id) on kashcare.notes to authenticated;

create policy notes_select on kashcare.notes for select to authenticated
  using (deleted_at is null and kashcare_private.can_read_note(tenant_id, episode_id, author_id));
create policy notes_insert on kashcare.notes for insert to authenticated
  with check (author_id = auth.uid() and kashcare_private.assigned_to_episode(tenant_id, episode_id));
create policy notes_update on kashcare.notes for update to authenticated
  using (author_id = auth.uid() and status = 'draft' and deleted_at is null
         and kashcare_private.is_clinician(tenant_id))
  with check (author_id = auth.uid() and kashcare_private.is_clinician(tenant_id));

grant select (id, tenant_id) on kashcare.note_goal_links to authenticated;
grant insert (id, tenant_id, note_id, goal_id) on kashcare.note_goal_links to authenticated;

create policy note_goal_links_select on kashcare.note_goal_links for select to authenticated
  using (kashcare_private.note_assigned(tenant_id, note_id));
create policy note_goal_links_insert on kashcare.note_goal_links for insert to authenticated
  with check (kashcare_private.note_assigned(tenant_id, note_id));

-- ---------------------------------------------------------------------------
-- treatment plans and goals (clinical)
-- ---------------------------------------------------------------------------
grant select (id, tenant_id) on kashcare.treatment_plans to authenticated;
grant insert (id, tenant_id, client_id, episode_id, review_date) on kashcare.treatment_plans to authenticated;
grant update (review_date, status) on kashcare.treatment_plans to authenticated;

create policy plans_select on kashcare.treatment_plans for select to authenticated
  using (deleted_at is null and kashcare_private.assigned_to_episode(tenant_id, episode_id));
create policy plans_insert on kashcare.treatment_plans for insert to authenticated
  with check (kashcare_private.assigned_to_episode(tenant_id, episode_id));
create policy plans_update on kashcare.treatment_plans for update to authenticated
  using (deleted_at is null and kashcare_private.assigned_to_episode(tenant_id, episode_id))
  with check (kashcare_private.assigned_to_episode(tenant_id, episode_id));

grant select (id, tenant_id) on kashcare.treatment_goals to authenticated;
grant insert (id, tenant_id, plan_id, description, interventions, target_date, status, progress)
  on kashcare.treatment_goals to authenticated;
grant update (description, interventions, target_date, status, progress)
  on kashcare.treatment_goals to authenticated;

create policy goals_select on kashcare.treatment_goals for select to authenticated
  using (deleted_at is null and kashcare_private.plan_assigned(tenant_id, plan_id));
create policy goals_insert on kashcare.treatment_goals for insert to authenticated
  with check (kashcare_private.plan_assigned(tenant_id, plan_id));
create policy goals_update on kashcare.treatment_goals for update to authenticated
  using (deleted_at is null and kashcare_private.plan_assigned(tenant_id, plan_id))
  with check (kashcare_private.plan_assigned(tenant_id, plan_id));

-- ---------------------------------------------------------------------------
-- assessments (definitions) and results (clinical)
-- ---------------------------------------------------------------------------
grant select on kashcare.assessments to authenticated;
grant insert (id, tenant_id, type, code, name, version, items, scoring) on kashcare.assessments to authenticated;
grant update (name, version, items, scoring) on kashcare.assessments to authenticated;

create policy assessments_select on kashcare.assessments for select to authenticated
  using (tenant_id is null or kashcare_private.is_staff(tenant_id));
create policy assessments_insert on kashcare.assessments for insert to authenticated
  with check (tenant_id is not null and type = 'custom'
              and kashcare_private.has_role(tenant_id, array['owner', 'clinic_admin', 'clinician']::kashcare.member_role[]));
create policy assessments_update on kashcare.assessments for update to authenticated
  using (tenant_id is not null
         and kashcare_private.has_role(tenant_id, array['owner', 'clinic_admin', 'clinician']::kashcare.member_role[]))
  with check (tenant_id is not null and type = 'custom'
              and kashcare_private.has_role(tenant_id, array['owner', 'clinic_admin', 'clinician']::kashcare.member_role[]));

grant select (id, tenant_id) on kashcare.assessment_results to authenticated;
grant insert (id, tenant_id, client_id, episode_id, session_id, assessment_id, answers, administered_at)
  on kashcare.assessment_results to authenticated;

create policy results_select on kashcare.assessment_results for select to authenticated
  using (deleted_at is null and kashcare_private.assigned_to_episode(tenant_id, episode_id));
create policy results_insert on kashcare.assessment_results for insert to authenticated
  with check (kashcare_private.assigned_to_episode(tenant_id, episode_id));

-- ---------------------------------------------------------------------------
-- documents (clinical)
-- ---------------------------------------------------------------------------
grant select (id, tenant_id) on kashcare.documents to authenticated;
grant insert (id, tenant_id, client_id, episode_id, storage_path, kind, file_name)
  on kashcare.documents to authenticated;

create policy documents_select on kashcare.documents for select to authenticated
  using (deleted_at is null and kashcare_private.on_care_team(tenant_id, client_id));
create policy documents_insert on kashcare.documents for insert to authenticated
  with check (kashcare_private.on_care_team(tenant_id, client_id));

-- ---------------------------------------------------------------------------
-- consents (revocation goes through a function in Step 4; no direct updates)
-- ---------------------------------------------------------------------------
grant select on kashcare.consents to authenticated;
grant insert (id, tenant_id, client_id, type, status, method, granted_at, given_by, guardian_id,
              template_version, document_id)
  on kashcare.consents to authenticated;

create policy consents_select on kashcare.consents for select to authenticated
  using (kashcare_private.is_front_office(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
create policy consents_insert on kashcare.consents for insert to authenticated
  with check (kashcare_private.is_billing(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));

-- ---------------------------------------------------------------------------
-- billing
-- ---------------------------------------------------------------------------
grant select on kashcare.invoices to authenticated;
grant insert (id, tenant_id, client_id, issued_on, due_on, status, subtotal_paise, cgst_paise,
              sgst_paise, igst_paise, total_paise, place_of_supply, sac_code, notes)
  on kashcare.invoices to authenticated;
grant update (issued_on, due_on, status, subtotal_paise, cgst_paise, sgst_paise, igst_paise,
              total_paise, place_of_supply, sac_code, notes)
  on kashcare.invoices to authenticated;

create policy invoices_select on kashcare.invoices for select to authenticated
  using (kashcare_private.is_billing(tenant_id) or kashcare_private.on_care_team(tenant_id, client_id));
create policy invoices_insert on kashcare.invoices for insert to authenticated
  with check (kashcare_private.is_billing(tenant_id));
create policy invoices_update on kashcare.invoices for update to authenticated
  using (kashcare_private.is_billing(tenant_id))
  with check (kashcare_private.is_billing(tenant_id));

grant select on kashcare.invoice_items to authenticated;
grant insert (id, tenant_id, invoice_id, session_id, description, amount_paise, waived)
  on kashcare.invoice_items to authenticated;
grant update (description, amount_paise, waived) on kashcare.invoice_items to authenticated;

create policy invoice_items_select on kashcare.invoice_items for select to authenticated
  using (kashcare_private.is_billing(tenant_id) or kashcare_private.invoice_on_care_team(tenant_id, invoice_id));
create policy invoice_items_insert on kashcare.invoice_items for insert to authenticated
  with check (kashcare_private.is_billing(tenant_id));
create policy invoice_items_update on kashcare.invoice_items for update to authenticated
  using (kashcare_private.is_billing(tenant_id))
  with check (kashcare_private.is_billing(tenant_id));

grant select on kashcare.payments to authenticated;
grant insert (id, tenant_id, invoice_id, amount_paise, method, provider, provider_ref, status, received_at)
  on kashcare.payments to authenticated;
grant update (status, provider_ref, received_at) on kashcare.payments to authenticated;

create policy payments_select on kashcare.payments for select to authenticated
  using (kashcare_private.is_billing(tenant_id) or kashcare_private.invoice_on_care_team(tenant_id, invoice_id));
create policy payments_insert on kashcare.payments for insert to authenticated
  with check (kashcare_private.is_billing(tenant_id));
create policy payments_update on kashcare.payments for update to authenticated
  using (kashcare_private.is_billing(tenant_id))
  with check (kashcare_private.is_billing(tenant_id));

-- ---------------------------------------------------------------------------
-- audit_events: owners and clinic admins read their practice's trail.
-- Nobody inserts directly (log_event / triggers only); nobody updates/deletes.
-- ---------------------------------------------------------------------------
grant select on kashcare.audit_events to authenticated;

create policy audit_select on kashcare.audit_events for select to authenticated
  using (kashcare_private.is_admin(tenant_id));

-- kashcare_private.counters: RLS on, no grants, no policies (definer access only).
