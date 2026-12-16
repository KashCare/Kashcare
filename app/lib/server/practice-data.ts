import "server-only";

import { cache } from "react";

import { allows, isRole, type Role } from "@/app/lib/permissions";
import { readIntake } from "@/app/lib/validation/clients";
import type {
  Assignment,
  ClientDetails,
  ClientListItem,
  ClientProfileData,
  ClientStatus,
  Clinician,
  ConsentStatus,
  ConsentSummary,
  ConsentType,
  EpisodePageData,
  EpisodeSummary,
  AssessmentDefinition,
  AssessmentResult,
  AuditAction,
  AuditEvent,
  AuditFilters,
  ConsentRecord,
  EpisodeTab,
  NoteDetail,
  NotePageData,
  NoteSummary,
  PracticeContext,
  SessionOption,
  TreatmentGoal,
  TreatmentPlan,
  TodayData,
} from "@/app/lib/practice-types";
import { db, getSessionContext } from "./tenancy";

/**
 * Reads for the practice screens. Always runs as the signed-in user, so RLS
 * and the audited read_* functions decide what comes back. Clinical content
 * is only ever fetched through those functions (which log each read).
 */

export class DataError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "DataError";
  }
}

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };

function unwrap<T>(result: Result<T>): T {
  if (result.error) throw new DataError(result.error.code ?? "db_error");
  return result.data as T;
}

const NOT_FOUND = /not_found/;
function isNotFound(result: Result<unknown>) {
  return Boolean(result.error && NOT_FOUND.test(result.error.message ?? ""));
}

const toRoles = (value: unknown): Role[] =>
  (Array.isArray(value) ? value : String(value ?? "").replace(/[{}]/g, "").split(",")).filter(isRole);

const displayName = (first: string, last: string | null, preferred: string | null) =>
  [preferred?.trim() || first, last].filter(Boolean).join(" ");

/** The practice the signed-in user is working in (first active membership for now). */
export const getPractice = cache(async function getPractice(): Promise<PracticeContext | null> {
  const context = await getSessionContext();
  const membership = context?.memberships[0];
  if (!context || !membership) return null;
  return {
    tenantId: membership.tenantId,
    tenantName: membership.tenantName,
    tenantType: membership.tenantType,
    roles: membership.roles,
    userId: context.userId,
  };
});

/** The signed-in user's display name (one lookup per request). */
export const getMyName = cache(async (userId: string): Promise<string | null> => {
  const { data } = await (await db()).from("profiles").select("full_name").eq("id", userId).maybeSingle<{ full_name: string }>();
  return data?.full_name || null;
});

export const isFrontOffice = (p: PracticeContext) =>
  p.roles.some((role) => role === "owner" || role === "clinic_admin" || role === "front_desk" || role === "campus_coordinator");
export const isClinician = (p: PracticeContext) => p.roles.includes("clinician");
export const isAdmin = (p: PracticeContext) => p.roles.includes("owner") || p.roles.includes("clinic_admin");
export const isBilling = (p: PracticeContext) => allows(p.roles, "billing", "read", "all");

export async function listClinicians(tenantId: string): Promise<Clinician[]> {
  const rows = unwrap(
    await (await db())
      .from("tenant_memberships")
      .select("user_id, roles, profile:profiles(full_name)")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .returns<{ user_id: string; roles: unknown; profile: { full_name: string } | null }[]>()
  );
  return (rows ?? [])
    .filter((row) => toRoles(row.roles).includes("clinician"))
    .map((row) => ({ id: row.user_id, name: row.profile?.full_name || "Unnamed clinician" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listClients(
  practice: PracticeContext,
  filters: { search?: string; status?: ClientStatus | null; clinicianId?: string | null }
): Promise<ClientListItem[]> {
  const rows = unwrap(
    await (await db()).rpc("list_clients", {
      p_tenant: practice.tenantId,
      p_search: filters.search || null,
      p_status: filters.status ?? null,
      p_clinician: filters.clinicianId ?? null,
    })
  ) as Record<string, unknown>[] | null;
  return (rows ?? []).map((r) => ({
    id: r.id as string,
    code: r.client_code as string,
    name: r.display_name as string,
    status: r.status as ClientStatus,
    clinicianId: (r.primary_clinician_id as string) ?? null,
    clinicianName: (r.primary_clinician_name as string) ?? null,
    phone: (r.phone as string) ?? null,
    language: (r.preferred_language as string) ?? null,
    nextSessionAt: (r.next_session_at as string) ?? null,
    lastSessionAt: (r.last_session_at as string) ?? null,
    therapyConsent: (r.therapy_consent as ConsentStatus) ?? null,
  }));
}

async function consentSummary(clientId: string): Promise<ConsentSummary> {
  const rows = unwrap(
    await (await db())
      .from("consents")
      .select("type, status, created_at")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .returns<{ type: ConsentType; status: ConsentStatus }[]>()
  );
  const summary: ConsentSummary = { therapy: null, data_processing: null, information_sharing: null, telehealth: null };
  for (const row of rows ?? []) {
    // Newest first; a granted consent wins over an older revoked one.
    if (summary[row.type] === null || (row.status === "granted" && summary[row.type] !== "granted")) summary[row.type] = row.status;
  }
  return summary;
}

export async function listClientConsents(clientId: string): Promise<ConsentRecord[]> {
  const rows = (unwrap(await (await db()).rpc("list_client_consents", { p_client: clientId })) as Record<string, unknown>[] | null) ?? [];
  return rows.map((r) => ({
    id: r.id as string,
    type: r.type as ConsentType,
    status: r.status as ConsentStatus,
    method: (r.method as ConsentRecord["method"]) ?? null,
    givenBy: r.given_by as ConsentRecord["givenBy"],
    guardianId: (r.guardian_id as string) ?? null,
    guardianName: (r.guardian_name as string) ?? null,
    templateVersion: (r.template_version as string) ?? null,
    language: r.language === "hi" ? "hi" : "en",
    grantedAt: (r.granted_at as string) ?? null,
    revokedAt: (r.revoked_at as string) ?? null,
    revokeReason: (r.revoke_reason as string) ?? null,
    recordedByName: (r.recorded_by_name as string) ?? null,
    createdAt: r.created_at as string,
  }));
}

/** Current status per purpose: the live (pending/granted) record, else the latest revoked one. */
export function summarizeConsents(history: ConsentRecord[]): ConsentSummary {
  const summary: ConsentSummary = { therapy: null, data_processing: null, information_sharing: null, telehealth: null };
  for (const record of history) {
    const current = summary[record.type];
    if (current === null || (current === "revoked" && record.status !== "revoked")) summary[record.type] = record.status;
  }
  return summary;
}

export async function listAuditEvents(practice: PracticeContext, filters: AuditFilters, options: { limit?: number; exportAll?: boolean } = {}): Promise<AuditEvent[]> {
  const istStart = (date: string) => (date ? `${date}T00:00:00+05:30` : null);
  const nextDay = (date: string) => {
    if (!date) return null;
    const d = new Date(`${date}T00:00:00+05:30`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString();
  };
  const rows =
    (unwrap(
      await (await db()).rpc("list_audit_events", {
        p_tenant: practice.tenantId,
        p_from: istStart(filters.from),
        p_to: nextDay(filters.to),
        p_actor: filters.actor || null,
        p_action: filters.action || null,
        p_entity_type: filters.entity || null,
        p_client: filters.client || null,
        p_before: filters.before,
        p_limit: options.limit ?? 50,
        p_export: options.exportAll ?? false,
      })
    ) as Record<string, unknown>[] | null) ?? [];
  return rows.map((r) => ({
    id: Number(r.id),
    occurredAt: r.occurred_at as string,
    actorId: (r.actor_id as string) ?? null,
    actorName: (r.actor_name as string) ?? null,
    actorRoles: toRoles(r.actor_roles),
    action: r.action as AuditAction,
    entityType: r.entity_type as string,
    entityId: (r.entity_id as string) ?? null,
    clientId: (r.client_id as string) ?? null,
    clientCode: (r.client_code as string) ?? null,
    reason: (r.reason as string) ?? null,
    changedFields: Array.isArray(r.changed_fields) ? (r.changed_fields as string[]) : String(r.changed_fields ?? "").replace(/[{}]/g, "").split(",").filter(Boolean),
    ip: (r.ip as string) ?? null,
  }));
}

/** Everyone who has been a member, for the audit "person" filter. */
export async function listMembers(tenantId: string): Promise<Clinician[]> {
  const rows =
    unwrap(
      await (await db())
        .from("tenant_memberships")
        .select("user_id, profile:profiles(full_name)")
        .eq("tenant_id", tenantId)
        .returns<{ user_id: string; profile: { full_name: string } | null }[]>()
    ) ?? [];
  return rows.map((r) => ({ id: r.user_id, name: r.profile?.full_name || "Team member" })).sort((a, b) => a.name.localeCompare(b.name));
}

function mapClient(r: Record<string, unknown>): ClientDetails {
  return {
    id: r.id as string,
    code: r.client_code as string,
    firstName: r.first_name as string,
    lastName: (r.last_name as string) ?? null,
    preferredName: (r.preferred_name as string) ?? null,
    dateOfBirth: (r.date_of_birth as string) ?? null,
    gender: (r.gender as string) ?? null,
    phone: (r.phone as string) ?? null,
    email: (r.email as string) ?? null,
    preferredLanguage: (r.preferred_language as string) ?? null,
    referralSource: (r.referral_source as string) ?? null,
    emergencyContactName: (r.emergency_contact_name as string) ?? null,
    emergencyContactPhone: (r.emergency_contact_phone as string) ?? null,
    emergencyContactRelation: (r.emergency_contact_relation as string) ?? null,
    status: r.status as ClientStatus,
    primaryClinicianId: (r.primary_clinician_id as string) ?? null,
    archivedAt: (r.archived_at as string) ?? null,
    dischargedAt: (r.discharged_at as string) ?? null,
    createdAt: r.created_at as string,
    erasureRequestedAt: (r.erasure_requested_at as string) ?? null,
    retainUntil: (r.retain_until as string) ?? null,
  };
}

/** Null when the client doesn't exist or the user may not see them. */
export async function getClientProfile(practice: PracticeContext, clientId: string): Promise<ClientProfileData | null> {
  const kc = await db();
  const profile = await kc.rpc("read_client_profile", { p_client: clientId });
  if (isNotFound(profile)) return null;
  const client = mapClient(unwrap(profile) as Record<string, unknown>);

  const [links, consentHistory, episodesRaw, clinicians, participantRows] = await Promise.all([
    kc
      .from("client_guardians")
      .select("id, guardian_id, relationship, has_legal_authority")
      .eq("client_id", clientId)
      .returns<{ id: string; guardian_id: string; relationship: string; has_legal_authority: boolean }[]>(),
    listClientConsents(clientId),
    kc.rpc("client_episode_summaries", { p_client: clientId }),
    listClinicians(practice.tenantId),
    kc.from("session_participants").select("session_id").eq("client_id", clientId).returns<{ session_id: string }[]>(),
  ]);

  const linkRows = unwrap(links) ?? [];
  const guardianRows = linkRows.length
    ? unwrap(
        await kc
          .from("guardians")
          .select("id, full_name, phone, email")
          .in("id", linkRows.map((l) => l.guardian_id))
          .returns<{ id: string; full_name: string; phone: string | null; email: string | null }[]>()
      ) ?? []
    : [];

  const sessionIds = (unwrap(participantRows) ?? []).map((p) => p.session_id);
  const next = sessionIds.length
    ? unwrap(
        await kc
          .from("sessions")
          .select("starts_at")
          .in("id", sessionIds)
          .eq("status", "scheduled")
          .gte("starts_at", new Date().toISOString())
          .order("starts_at")
          .limit(1)
          .returns<{ starts_at: string }[]>()
      )?.[0]?.starts_at ?? null
    : null;

  const episodes: EpisodeSummary[] = ((unwrap(episodesRaw) as Record<string, unknown>[] | null) ?? []).map((e) => ({
    id: e.id as string,
    status: e.status as EpisodeSummary["status"],
    startDate: e.start_date as string,
    endDate: (e.end_date as string) ?? null,
    clinicianId: e.primary_clinician_id as string,
    clinicianName: (e.primary_clinician_name as string) ?? null,
    unsignedNotes: Number(e.unsigned_notes ?? 0),
    canOpen: Boolean(e.can_open),
  }));

  const frontOffice = isFrontOffice(practice);
  const clinician = isClinician(practice);
  const onCareTeam = clinician && (client.primaryClinicianId === practice.userId || episodes.some((e) => e.canOpen));
  const restricted = client.erasureRequestedAt !== null;

  return {
    practice,
    client,
    clinicianName: clinicians.find((c) => c.id === client.primaryClinicianId)?.name ?? null,
    guardians: linkRows.map((link) => {
      const guardian = guardianRows.find((g) => g.id === link.guardian_id);
      return {
        linkId: link.id,
        guardianId: link.guardian_id,
        name: guardian?.full_name ?? "Guardian",
        relationship: link.relationship,
        phone: guardian?.phone ?? null,
        email: guardian?.email ?? null,
        hasLegalAuthority: link.has_legal_authority,
      };
    }),
    consents: summarizeConsents(consentHistory),
    consentHistory,
    episodes,
    nextSessionAt: next,
    clinicians,
    permissions: {
      // An applied erasure request makes the record read-only.
      edit: !restricted && (frontOffice || onCareTeam),
      archive: !restricted && client.status !== "archived" && (frontOffice || (clinician && client.primaryClinicianId === practice.userId)),
      discharge: !restricted && client.status !== "discharged" && onCareTeam,
      reactivate: !restricted && client.status !== "active" && (frontOffice || onCareTeam),
      openEpisode: client.status === "active" && onCareTeam,
      assignClinician: frontOffice,
      manageConsent: client.status === "active" && (isBilling(practice) || onCareTeam),
      viewAudit: isAdmin(practice),
      exportData: frontOffice || onCareTeam,
      logRequest: frontOffice || onCareTeam,
    },
  };
}

/** Null when the episode doesn't exist or the user isn't on its care team. */
export async function getEpisodePage(
  practice: PracticeContext,
  clientId: string,
  episodeId: string,
  tab: EpisodeTab = "overview"
): Promise<EpisodePageData | null> {
  const kc = await db();
  const episodeResult = await kc.rpc("read_episode", { p_episode: episodeId });
  if (isNotFound(episodeResult)) return null;
  const e = unwrap(episodeResult) as Record<string, unknown>;
  if (e.client_id !== clientId) return null;

  const [clientRow, notesRaw, assignmentsRaw, consents, clinicians] = await Promise.all([
    kc
      .from("clients")
      .select("first_name, last_name, preferred_name, client_code, status")
      .eq("id", clientId)
      .maybeSingle<{ first_name: string; last_name: string | null; preferred_name: string | null; client_code: string; status: ClientStatus }>(),
    kc.rpc("list_note_summaries", { p_episode: episodeId }),
    kc.rpc("list_episode_assignments", { p_episode: episodeId }),
    consentSummary(clientId),
    listClinicians(practice.tenantId),
  ]);

  const client = unwrap(clientRow);
  if (!client) return null;
  const nameOf = (id: string | null) => clinicians.find((c) => c.id === id)?.name ?? null;
  const notes = ((unwrap(notesRaw) as Record<string, unknown>[] | null) ?? []).map(mapNoteSummary);
  const intakeSummary = notes.find((n) => n.template === "intake" && !n.amendsNoteId);

  // Clinical content is read (and logged) only for the tab being viewed.
  let intake: EpisodePageData["intake"] = null;
  if (tab === "overview" && intakeSummary) {
    const note = mapNoteDetail(unwrap(await kc.rpc("read_note", { p_note: intakeSummary.id })) as Record<string, unknown>);
    intake = { id: note.id, status: note.status, content: readIntake(note.content), signedAt: note.signedAt, isMine: note.authorId === practice.userId };
  }
  const plan = tab === "plan" ? await getTreatmentPlan(episodeId) : null;
  const sessionOptions = tab === "notes" ? await listSessionOptions(episodeId) : null;
  const assessments =
    tab === "assessments" ? { results: await listAssessmentResults(episodeId), definitions: await listAssessmentDefinitions() } : null;

  const assignments: Assignment[] = ((unwrap(assignmentsRaw) as Record<string, unknown>[] | null) ?? []).map((a) => ({
    id: a.id as string,
    clinicianId: a.clinician_id as string,
    clinicianName: (a.clinician_name as string) ?? null,
    from: a.assigned_from as string,
    to: (a.assigned_to as string) ?? null,
    reason: (a.reason as string) ?? null,
  }));

  return {
    practice,
    tab,
    clientName: displayName(client.first_name, client.last_name, client.preferred_name),
    clientCode: client.client_code,
    clientStatus: client.status,
    episode: {
      id: e.id as string,
      clientId,
      status: e.status as EpisodePageData["episode"]["status"],
      startDate: e.start_date as string,
      endDate: (e.end_date as string) ?? null,
      presentingConcern: (e.presenting_concern as string) ?? null,
      dischargeSummary: (e.discharge_summary as string) ?? null,
      clinicianId: e.primary_clinician_id as string,
    },
    clinicianName: nameOf(e.primary_clinician_id as string),
    intake,
    hasIntake: Boolean(intakeSummary),
    notes,
    sessionOptions,
    plan,
    assessments,
    assignments,
    consents,
    clinicians,
    canTransfer: isAdmin(practice) || e.primary_clinician_id === practice.userId,
  };
}

function mapNoteSummary(n: Record<string, unknown>): NoteSummary {
  return {
    id: n.id as string,
    template: n.template as NoteSummary["template"],
    status: n.status as NoteSummary["status"],
    authorId: n.author_id as string,
    authorName: (n.author_name as string) ?? null,
    sessionId: (n.session_id as string) ?? null,
    sessionStartsAt: (n.session_starts_at as string) ?? null,
    amendsNoteId: (n.amends_note_id as string) ?? null,
    createdAt: n.created_at as string,
    updatedAt: n.updated_at as string,
    signedAt: (n.signed_at as string) ?? null,
  };
}

function mapNoteDetail(n: Record<string, unknown>, authorName: string | null = null): NoteDetail {
  return {
    id: n.id as string,
    template: n.template as NoteDetail["template"],
    status: n.status as NoteDetail["status"],
    content: (n.content && typeof n.content === "object" ? n.content : {}) as Record<string, unknown>,
    authorId: n.author_id as string,
    authorName,
    sessionId: (n.session_id as string) ?? null,
    amendsNoteId: (n.amends_note_id as string) ?? null,
    createdAt: n.created_at as string,
    updatedAt: n.updated_at as string,
    signedAt: (n.signed_at as string) ?? null,
  };
}

/** The episode's treatment plan with goals (a logged read). Null when there is none. */
export async function getTreatmentPlan(episodeId: string): Promise<TreatmentPlan | null> {
  const raw = unwrap(await (await db()).rpc("read_treatment_plan", { p_episode: episodeId })) as Record<string, unknown> | null;
  if (!raw) return null;
  return {
    id: raw.id as string,
    status: raw.status as TreatmentPlan["status"],
    reviewDate: (raw.reviewDate as string) ?? null,
    createdAt: raw.createdAt as string,
    updatedAt: raw.updatedAt as string,
    goals: ((raw.goals as Record<string, unknown>[]) ?? []).map((g) => ({
      id: g.id as string,
      description: g.description as string,
      interventions: (g.interventions as string) ?? null,
      targetDate: (g.targetDate as string) ?? null,
      status: g.status as TreatmentGoal["status"],
      progress: Number(g.progress ?? 0),
      updatedAt: g.updatedAt as string,
      linkedNotes: Number(g.linkedNotes ?? 0),
    })),
  };
}

export async function listAssessmentResults(episodeId: string): Promise<AssessmentResult[]> {
  const rows = (unwrap(await (await db()).rpc("list_episode_assessments", { p_episode: episodeId })) as Record<string, unknown>[] | null) ?? [];
  return rows.map((r) => ({
    id: r.id as string,
    assessmentId: r.assessment_id as string,
    code: r.code as string,
    name: r.name as string,
    totalScore: Number(r.total_score),
    maxScore: Number(r.max_score),
    severityBand: (r.severity_band as string) ?? null,
    answers: Array.isArray(r.answers) ? (r.answers as number[]) : [],
    administeredAt: r.administered_at as string,
    administeredBy: (r.administered_by as string) ?? null,
    administeredByName: (r.administered_by_name as string) ?? null,
  }));
}

/** Built-in scales (PHQ-9, GAD-7) plus any custom ones the practice has. */
export async function listAssessmentDefinitions(): Promise<AssessmentDefinition[]> {
  const rows =
    unwrap(
      await (await db())
        .from("assessments")
        .select("id, code, name, items, scoring")
        .order("name")
        .returns<{ id: string; code: string; name: string; items: { id: string; text: string }[]; scoring: Record<string, unknown> }[]>()
    ) ?? [];
  return rows.map((a) => {
    const options = (Array.isArray(a.scoring.options) ? a.scoring.options : []) as { value: number; label: string }[];
    const max = Number(a.scoring.max ?? 0);
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      stem: typeof a.scoring.stem === "string" ? a.scoring.stem : null,
      items: a.items,
      options,
      itemMax: max,
      maxScore: max * a.items.length,
    };
  });
}

export async function listSessionOptions(episodeId: string): Promise<SessionOption[]> {
  const rows = (unwrap(await (await db()).rpc("note_session_options", { p_episode: episodeId })) as Record<string, unknown>[] | null) ?? [];
  return rows.map((s) => ({
    sessionId: s.session_id as string,
    startsAt: s.starts_at as string,
    endsAt: s.ends_at as string,
    mode: s.mode as SessionOption["mode"],
    status: s.status as SessionOption["status"],
    clinicianName: (s.clinician_name as string) ?? null,
    noteId: (s.note_id as string) ?? null,
  }));
}

/**
 * The note editor. `noteId` null means a new note described by `draft`.
 * Null when the note or episode isn't visible to this user.
 */
export async function getNotePage(
  practice: PracticeContext,
  clientId: string,
  episodeId: string,
  noteId: string | null,
  draft: NotePageData["draft"]
): Promise<NotePageData | null> {
  const kc = await db();
  const episodeResult = await kc.rpc("read_episode", { p_episode: episodeId });
  if (isNotFound(episodeResult)) return null;
  const e = unwrap(episodeResult) as Record<string, unknown>;
  if (e.client_id !== clientId) return null;

  const [clientRow, summariesRaw, sessionOptions] = await Promise.all([
    kc
      .from("clients")
      .select("first_name, last_name, preferred_name, client_code")
      .eq("id", clientId)
      .maybeSingle<{ first_name: string; last_name: string | null; preferred_name: string | null; client_code: string }>(),
    kc.rpc("list_note_summaries", { p_episode: episodeId }),
    listSessionOptions(episodeId),
  ]);
  const client = unwrap(clientRow);
  if (!client) return null;
  const summaries = ((unwrap(summariesRaw) as Record<string, unknown>[] | null) ?? []).map(mapNoteSummary);
  const authorOf = (id: string) => summaries.find((s) => s.id === id)?.authorName ?? null;

  const readNote = async (id: string) => {
    const result = await kc.rpc("read_note", { p_note: id });
    if (isNotFound(result)) return null;
    return mapNoteDetail(unwrap(result) as Record<string, unknown>, authorOf(id));
  };

  let note: NoteDetail | null = null;
  if (noteId) {
    note = await readNote(noteId);
    // Intakes are edited on the episode overview, not in the note editor.
    if (!note || (note.template === "intake" && !note.amendsNoteId)) return null;
    const episodeOfNote = summaries.some((s) => s.id === note!.id);
    if (!episodeOfNote) return null;
  }
  const parentId = note?.amendsNoteId ?? (noteId ? null : draft.amendsNoteId);
  const parent = parentId ? await readNote(parentId) : null;
  if (parentId && !parent) return null;

  const amendments: NoteDetail[] = note && !note.amendsNoteId
    ? ((unwrap(await kc.rpc("list_note_amendments", { p_note: note.id })) as Record<string, unknown>[] | null) ?? []).map((a) =>
        mapNoteDetail(a, authorOf(a.id as string))
      )
    : [];

  // Goals are only needed to link while writing; reading the plan is logged.
  const writable = (e.status as string) !== "closed" || Boolean(parentId);
  const editing = isClinician(practice) && writable && (note === null || (note.status === "draft" && note.authorId === practice.userId));
  const plan = editing || (note?.content.goalIds as unknown[] | undefined)?.length ? await getTreatmentPlan(episodeId).catch(() => null) : null;

  return {
    practice,
    clientName: displayName(client.first_name, client.last_name, client.preferred_name),
    clientCode: client.client_code,
    episode: { id: episodeId, clientId, status: e.status as NotePageData["episode"]["status"], startDate: e.start_date as string },
    note,
    draft,
    parent,
    amendments,
    sessionOptions,
    goals: plan?.goals ?? [],
    canWrite: editing,
    canAmend: isClinician(practice) && note?.status === "signed" && !note.amendsNoteId,
  };
}

export async function getToday(practice: PracticeContext, day: string): Promise<TodayData> {
  const kc = await db();
  const clinician = isClinician(practice);
  const admin = isAdmin(practice);
  const billing = isBilling(practice);

  const [sessions, queue, backlog, gaps, followUps, overdue, me] = await Promise.all([
    kc.rpc("today_sessions", { p_tenant: practice.tenantId, p_day: day }),
    clinician ? kc.rpc("note_queue", { p_tenant: practice.tenantId }) : Promise.resolve({ data: null, error: null }),
    admin ? kc.rpc("note_backlog", { p_tenant: practice.tenantId }) : Promise.resolve({ data: null, error: null }),
    kc.rpc("consent_gaps", { p_tenant: practice.tenantId }),
    kc.rpc("follow_ups", { p_tenant: practice.tenantId }),
    billing ? kc.rpc("overdue_invoices", { p_tenant: practice.tenantId }) : Promise.resolve({ data: null, error: null }),
    kc.from("profiles").select("full_name").eq("id", practice.userId).maybeSingle<{ full_name: string }>(),
  ]);

  const rows = (result: Result<unknown>) => (unwrap(result) as Record<string, unknown>[] | null) ?? [];

  return {
    practice,
    userName: unwrap(me)?.full_name || null,
    day,
    sessions: rows(sessions).map((s) => ({
      sessionId: s.session_id as string,
      startsAt: s.starts_at as string,
      endsAt: s.ends_at as string,
      mode: s.mode as TodayData["sessions"][number]["mode"],
      status: s.status as TodayData["sessions"][number]["status"],
      clinicianId: s.clinician_id as string,
      clinicianName: (s.clinician_name as string) ?? null,
      clientId: s.client_id as string,
      clientName: s.client_name as string,
      episodeId: (s.episode_id as string) ?? null,
      noteStatus: (s.note_status as "draft" | "signed" | null) ?? null,
    })),
    noteQueue: clinician
      ? rows(queue).map((q) => ({
          noteId: (q.note_id as string) ?? null,
          sessionId: (q.session_id as string) ?? null,
          sessionAt: (q.session_at as string) ?? null,
          clientId: q.client_id as string,
          clientName: q.client_name as string,
          episodeId: (q.episode_id as string) ?? null,
          state: q.state as "draft" | "missing",
          overdue: Boolean(q.overdue),
        }))
      : null,
    backlog: admin
      ? rows(backlog).map((b) => ({
          clinicianId: b.clinician_id as string,
          clinicianName: (b.clinician_name as string) ?? null,
          unsigned: Number(b.unsigned ?? 0),
          overdue: Number(b.overdue ?? 0),
          missing: Number(b.missing ?? 0),
        }))
      : null,
    consentGaps: rows(gaps).map((g) => ({
      clientId: g.client_id as string,
      clientName: g.client_name as string,
      missing: toConsentTypes(g.missing),
    })),
    followUps: rows(followUps).map((f) => ({
      clientId: f.client_id as string,
      clientName: f.client_name as string,
      clinicianName: (f.primary_clinician_name as string) ?? null,
      lastSessionAt: (f.last_session_at as string) ?? null,
    })),
    overdueInvoices:
      billing
        ? rows(overdue).map((i) => ({
            invoiceId: i.invoice_id as string,
            number: i.number as string,
            clientId: i.client_id as string,
            clientName: i.client_name as string,
            totalPaise: Number(i.total_paise),
            paidPaise: Number(i.paid_paise),
            dueOn: i.due_on as string,
            daysOverdue: Number(i.days_overdue),
          }))
        : null,
  };
}

function toConsentTypes(value: unknown): ConsentType[] {
  const list = Array.isArray(value) ? value : String(value ?? "").replace(/[{}]/g, "").split(",");
  return list.filter((v): v is ConsentType => ["therapy", "data_processing", "information_sharing", "telehealth"].includes(String(v)));
}

/** Today's date in India, as YYYY-MM-DD. */
export function indiaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}
