# Step 1: Database schema and access rules (proposal)

Status: **approved and implemented in Step 1** (`packages/db/supabase/migrations/20261211000100`–`000500`). Nothing has been run against a live database yet.

Changes from the reviewed proposal:
- **The database tests run in PGlite, an in-memory Postgres, not against the dev project.** They need no keys or network, so they can run on every change. A smaller run against the dev project can follow once you confirm the keys.
- **Clinical tables grant `SELECT` on `(id, tenant_id)` only, not "no `SELECT`".** Postgres needs this for `UPDATE … WHERE id = …`. Content columns are still readable only through the audited `read_*` functions.
- **Some functions move to the steps that need them.** Episode-metadata, transfer and consent-revoke functions come in Steps 2 and 4, and document storage-bucket policies with the documents feature.

Stack: Supabase Postgres, Supabase Auth, row-level security (RLS) and SQL migrations in `packages/db/supabase/migrations/`.

## 1. Key decisions

1. **New tables live in their own schema, `kashcare`, not `public`.**
   - The legacy `create_my_workspace` function and its tables (probably `workspaces`, maybe `profiles`) live in `public`. A separate schema means no name clash with them, even ones we haven't seen.
   - Private helper functions go in `kashcare_private`, which the API never exposes.
   - One manual step: add `kashcare` to *Settings → Data API → Exposed schemas* in the dev project.
2. **Deny by default.**
   - RLS is enabled and forced on every table.
   - `anon` gets no privileges at all.
   - `authenticated` gets only the privileges listed in the access tables below.
   - No table has a `DELETE` grant.
3. **Every row carries `tenant_id`.**
   - Foreign keys are composite, for example `(tenant_id, client_id) → clients(tenant_id, id)`. The database therefore refuses a row in practice A that points to a client in practice B, even when the code is buggy.
4. **Clinical reads always go through audited functions.**
   - The clinical tables are episodes, notes, plans, goals, assessment results and documents.
   - On these tables `authenticated` has **no `SELECT` grant**. Reads go through `kashcare.read_*` functions, which check permission with the same helpers the RLS policies use, write a `read` audit event, and return the rows.
   - This guarantees that every clinical read is logged. Otherwise a signed-in user could query the API directly and skip the log.
   - Cost: one function per read shape, for example `read_note`, `list_episode_notes` and `read_client_clinical_summary`.
5. **Multi-step changes are single database functions, so they are atomic.**
   - Examples: create a practice, sign a note, transfer an episode, record or revoke consent, record a payment, soft delete.
   - Each one runs in one transaction and writes its audit event in the same transaction.
6. **Roles are checked twice.**
   - First in Next.js server actions and the API, through `packages/shared/src/permissions.ts`, a typed copy of the access tables below.
   - Then again by RLS and the functions. Tests check that the two agree.
7. **The service-role key is used only in the seed script and the test setup.**
   - It is loaded through `src/lib/supabase/admin.ts`, which imports `server-only`, so any client bundle that imports it fails the build.
   - At runtime the app always calls the database as the signed-in user.
8. **Time and money**
   - Every timestamp is `timestamptz`, stored in UTC and shown in Asia/Kolkata.
   - Money is integer **paise**, never floats.
9. **MFA (optional).**
   - If a user has turned on a TOTP factor, the membership helper requires the session to have passed MFA (`aal2`). A stolen password alone then can't open clinical data.
   - Users who haven't turned on MFA aren't affected.
10. **Encryption.**
    - Supabase encrypts the disk (AES-256), and document links are signed and expire after 60 seconds.
    - I'm proposing **not** to encrypt individual columns such as note text in Step 1. It would break search and needs a key-management design of its own. I'd revisit this before going live.

## 2. Enums

| Enum | Values |
|---|---|
| `tenant_type` | solo, clinic, campus |
| `member_role` | owner, clinic_admin, clinician, front_desk, campus_coordinator, client, guardian |
| `membership_status` | invited, active, suspended, removed |
| `client_status` | active, archived, discharged |
| `episode_status` | open, on_hold, closed |
| `session_status` | scheduled, completed, cancelled, no_show, rescheduled |
| `session_kind` / `session_mode` | individual, group / in_person, video, phone |
| `note_template` | soap, dap, free_form, intake, closure |
| `note_status` | draft, signed |
| `goal_status` | active, achieved, revised, discontinued |
| `assessment_type` | phq9, gad7, custom |
| `consent_type` | therapy, data_processing, information_sharing, telehealth |
| `consent_status` | pending, granted, revoked |
| `consent_method` | in_person_signature, electronic, verbal_recorded |
| `invoice_status` | draft, issued, partially_paid, paid, waived, void |
| `payment_method` / `payment_status` | upi, card, cash, bank_transfer / pending, succeeded, failed, refunded |
| `invitation_status` | pending, accepted, revoked, expired |
| `audit_action` | create, read, update, delete, export, login, sign, revoke, transfer |

## 3. Tables

Every table has `id uuid`, `tenant_id`, `created_at` and `updated_at`. Clinical tables also have `deleted_at`, `deleted_by` and `delete_reason`.

### Practice and people

| Table | Main columns | Notes |
|---|---|---|
| `tenants` | name, type, slug (booking URL), city, languages[], default_session_minutes, default_fee_paise, timezone (default Asia/Kolkata), gstin, legal_name, state_code, **is_demo** | Created only through `create_tenant()`, which also creates the owner membership. |
| `profiles` | id = `auth.users.id`, full_name, phone | This is the prompt's "User". Login, MFA and passwords stay in Supabase Auth. |
| `tenant_memberships` | user_id, **roles member_role[]**, status, unique(tenant, user) | A user can hold several roles, so a solo practitioner is `{owner, clinician}`. |
| `invitations` | email, roles[], token_hash, invited_by, expires_at, status, accepted_by | The plain token is only sent by email; only its hash is stored. Accepted through `accept_invitation(token)`, which checks that the signed-in user's email matches. |
| `locations` | name, address, city, is_virtual, archived_at | |

### Clients and care

| Table | Main columns | Notes |
|---|---|---|
| `clients` | client_code, first/last/preferred name, dob, gender, phone, email, preferred_language, referral_source, emergency contact (name, phone, relation), status, primary_clinician_id, closure_summary, archived_at, discharged_at, portal_user_id | Archive and discharge change the status. Soft delete is a separate step that sets `deleted_at`, through the data-rights process. |
| `guardians` | full_name, phone, email, portal_user_id | |
| `client_guardians` | client_id, guardian_id, relationship, has_legal_authority | Needed for consent on behalf of minors. |
| `episodes` *(clinical)* | client_id, primary_clinician_id, start_date, end_date, presenting_concern, status, discharge_summary, closed_at | |
| `episode_assignments` *(clinical)* | episode_id, clinician_id, assigned_from, assigned_to, reason | **Added to the prompt's list.** Keeps the full history of transfers between clinicians. |
| `sessions` | clinician_id, location_id, starts_at, ends_at, kind, mode, status, series_id, recurrence_rule, fee_paise, cancelled_at, cancel_reason | |
| `session_participants` | session_id, client_id, episode_id, attendance | **Added to the prompt's list** so group sessions in Step 5 don't need a breaking schema change. An individual session has one participant. |
| `notes` *(clinical)* | episode_id (required), session_id, client_id, author_id, template, content jsonb, status, signed_at, signed_by, amends_note_id | A trigger blocks every change once a note is signed. Corrections are added as a new note that points to the original (`amends_note_id`). |
| `note_goal_links` *(clinical)* | note_id, goal_id | Links progress notes to goals. |
| `treatment_plans` *(clinical)* | episode_id, client_id, review_date, status | |
| `treatment_goals` *(clinical)* | plan_id, description, interventions, target_date, status, progress 0–100 | |
| `assessments` | tenant_id (null for built-ins), type, name, version, items jsonb, scoring jsonb | PHQ-9 and GAD-7 are seeded as built-ins. |
| `assessment_results` *(clinical)* | episode_id (required), session_id, client_id, assessment_id, answers jsonb, total_score, severity_band, administered_by, administered_at | Results are never edited. A mistake is soft-deleted with a reason and the assessment entered again. |
| `consents` | client_id, type, status, method, granted_at, revoked_at, revoke_reason, given_by (client or guardian), guardian_id, template_version, document_id, recorded_by | Only two status changes are allowed: pending → granted and granted → revoked. Consent is never deleted. `has_active_consent(client, type)` is what blocks information sharing. |
| `documents` *(clinical)* | client_id, episode_id, storage_path, kind, uploaded_by | Kept in a private storage bucket. Links are signed and short-lived. |

### Billing

| Table | Main columns | Notes |
|---|---|---|
| `invoices` | client_id, number (unique within a practice, from a per-practice counter), issued_on, due_on, status, subtotal_paise, cgst/sgst/igst_paise, total_paise, place_of_supply, sac_code | GST-ready fields only. The GST rate is set per practice, and the app makes no claim about tax treatment. |
| `invoice_items` | invoice_id, session_id, description, amount_paise, waived | Gives each session its paid, part-paid or waived status. |
| `payments` | invoice_id, amount_paise, method, provider ('mock' for now), provider_ref, status, received_at | Payments are never edited after they succeed. A refund is recorded as a new row. |

### Audit

| Table | Columns | Notes |
|---|---|---|
| `audit_events` | id bigint, tenant_id, actor_id, actor_roles, action, entity_type, entity_id, occurred_at, ip, user_agent, reason, changed_fields text[] | **Append-only.** No update or delete grant for anyone, and a trigger rejects `UPDATE`, `DELETE` and `TRUNCATE` even for the service role. Rows are written only by triggers and the `kashcare_private.log_event()` function. `changed_fields` holds column **names**, never values, so no health information gets into the log. Kept for at least a year; nothing is ever deleted. |

Indexes: on `tenant_id` everywhere, and on `client_id`, `episode_id`, `clinician_id`/`author_id`, `starts_at` and `status`. Partial indexes use `where deleted_at is null`.

## 4. Who can do what

Key:
- **R** read, **C** create, **U** update, **D** soft delete (through a function, with a reason), **—** no access.
- **team** means the client's care team: their primary clinician plus any clinician currently assigned to one of their episodes.
- **fn** means the action goes through a checked function, not a direct table write.
- Every rule is also limited to the user's own practice, and is checked again on every request.

| Table | Owner | Clinic admin | Clinician | Front desk | Campus coord. | Client / Guardian |
|---|---|---|---|---|---|---|
| tenants | R U | R U¹ | R | R | R | — |
| profiles | R (team list), U self | R, U self | R, U self | R, U self | R, U self | — |
| tenant_memberships | R C U | R C U² | R | R | R | — |
| invitations | R C U | R C U² | — | — | — | accept fn |
| locations | R C U | R C U | R | R | R | — |
| clients, guardians, client_guardians | R C U D | R C U D | R U team, C³ | R C U | R C U | — |
| episodes, episode_assignments | team only⁴ | metadata fn⁵ | R C U team; transfer fn⁶ | metadata fn⁵ | metadata fn⁵ | — |
| sessions, session_participants | R C U | R C U | R C U own + team | R C U | R C U | — |
| notes, note_goal_links | team only⁴ | — | R author or assigned; C team; U and D author while draft; sign fn | — | — | — |
| treatment_plans, goals | team only⁴ | — | R C U D team | — | — | — |
| assessments (scale definitions) | R C U⁷ | R C U⁷ | R C U⁷ | R | R | — |
| assessment_results | team only⁴ | — | R C team, D⁸ | — | — | — |
| consents | R C, revoke fn | R C, revoke fn | R C team, revoke fn | R C, revoke fn | R | — |
| documents | team only⁴ | — | R C D team | — | — | — |
| invoices, items, payments | R C U | R C U | R team | R C U | — | — |
| audit_events | R | R | — | — | — | — |

Footnotes:
1. A clinic admin can't change the practice type, `is_demo` or ownership.
2. A clinic admin can't grant or remove the owner role, and nobody can change their own roles.
3. A clinician who creates a client becomes that client's primary clinician.
4. An owner sees clinical records only if they are also a clinician on that client's care team. A solo owner always is. **There is no "see everything" switch.** A supervised "break-glass" access option could come later, and it would be audited.
5. Admin, front desk and coordinator staff can see that an episode exists, its status, clinician and dates, and how many notes are unsigned or overdue. They never see presenting concerns, note text or scores. This feeds the Today page.
6. A transfer can be made by the primary clinician, an owner or a clinic admin. It closes the old assignment and opens a new one.
7. Only the practice's own custom scales can be edited; the built-in PHQ-9 and GAD-7 can't.
8. Soft delete of an assessment result is for correcting mistakes, and only the clinician who gave the assessment can do it.

**Client and guardian roles:** Phase 1 has no client portal, so these roles exist in the enum but get **no access to any table**. Invitations are also limited to staff roles for now. Their policies will be added together with a portal, which follows deny-by-default.

**Soft delete:** there are no `DELETE` policies. `kashcare.soft_delete(entity, id, reason)` checks the role, sets `deleted_at`, and writes an audit event. Normal reads hide deleted rows. Signed notes and consents can never be soft-deleted.

## 5. Audit coverage

| Event | How it's recorded |
|---|---|
| create, update, delete on clinical tables, clients, consents and payments | A generic trigger records the column names that changed. |
| read of clinical data or a client profile | Logged inside the `read_*` functions. |
| sign, revoke, transfer, export | Logged inside those functions. |
| login | A server action after sign-in calls `log_event('login')`, recording IP and user agent. |
| application logs | Go through `app/lib/log.ts`, which only accepts an event name, IDs and an error code, never row data. Database error details, which can repeat values, are turned into generic messages. |

## 6. Demo mode

- **The current cookie-based demo stays as it is.** It uses the browser's local storage and never touches the database.
- **The seed creates one demo practice** with `is_demo = true` ("Sample Practice"). All its people are made up and use `@example.test` email addresses.
- **Demo users are members of that practice only.** The access rules above therefore stop them from writing into any real practice.
- **The demo practice can't be marked real, and a real one can't be marked demo.** A trigger blocks changing `is_demo` after creation.

## 7. Onboarding and the legacy function

- Onboarding will call the new `kashcare.create_tenant()` instead of `create_my_workspace`.
- The legacy function and its tables are left completely untouched.
- **Possible conflict to decide:** any real user who already created a workspace with the legacy function won't have a `kashcare.tenants` row. Moving their data across would be a separate, explicit migration, which I won't do without your approval.

## 8. Tests in Step 1

- **Unit tests (Vitest):** the role matrix in `permissions.ts`, plus helpers such as soft-delete rules and how invitation tokens are handled.
- **Database tests (Vitest against the dev project):**
  - They are **skipped unless the dev database variables are set**.
  - The setup creates two practices with one user per role, using the service role, in tests only.
  - **Practice isolation:** every table is checked in both directions, so no user can read or write the other practice's rows.
  - **Role permissions:** each cell of the access table above is checked.
  - **Audit:** creates, reads through functions, updates and soft deletes each produce exactly one event, with no values recorded; updating or deleting an audit event fails, even with the service role.
- **Browser tests (Playwright):** smoke tests for login, onboarding, the demo cookie flow and protected-route redirects. The full solo practitioner flow comes in Step 7.

## 9. What I need from you

1. **Dev project keys in `.env.local`:**
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`, for the seed and tests only
   - the database connection string, for applying migrations
2. **Expose the new schema:** add `kashcare` to the dev project's exposed schemas.
3. **A schema-only export from production** (`supabase db dump --schema-only`, or the SQL from the dashboard). The new dev project won't contain the legacy function, so this is the only way to check for conflicts without my touching production.
