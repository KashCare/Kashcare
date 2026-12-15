/**
 * Step 3: session notes (sign, amend, goal links), treatment plans and
 * assessment results, including who can read them and what is logged.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { affectedAs, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
const PHQ9 = "00000000-0000-4000-8000-000000000009";
const GAD7 = "00000000-0000-4000-8000-000000000007";

beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));

async function newEpisode(firstName: string) {
  const client = randomUUID();
  const episode = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id) values ($1, $2, $3, $4)", [
    client, w.tenants.A, firstName, w.users.clin1.id,
  ]);
  await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
    episode, w.tenants.A, client, w.users.clin1.id,
  ]);
  return { client, episode };
}

async function draftNote(author: TestUser, client: string, episode: string, content: object, extra: { session?: string; amends?: string } = {}) {
  const id = randomUUID();
  await call(author,
    `insert into kashcare.notes (id, tenant_id, client_id, episode_id, author_id, session_id, amends_note_id, template, content)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, w.tenants.A, client, episode, author.id, extra.session ?? null, extra.amends ?? null, extra.amends ? "free_form" : "soap", JSON.stringify(content)]);
  return id;
}

async function newPlan(episode: string, client: string) {
  const plan = randomUUID();
  await call(w.users.clin1, "insert into kashcare.treatment_plans (id, tenant_id, client_id, episode_id, review_date) values ($1, $2, $3, $4, '2027-02-01')", [
    plan, w.tenants.A, client, episode,
  ]);
  return plan;
}

async function newGoal(plan: string, description: string) {
  const goal = randomUUID();
  await call(w.users.clin1, "insert into kashcare.treatment_goals (id, tenant_id, plan_id, description) values ($1, $2, $3, $4)", [goal, w.tenants.A, plan, description]);
  return goal;
}

const readsOf = async (entityId: string) =>
  (await w.db.query("select 1 from kashcare.audit_events where entity_id = $1 and action = 'read'", [entityId])).rows.length;

describe("notes", () => {
  it("allows only one primary note per client per session", async () => {
    const error = await errorOf(draftNote(w.users.clin1, w.ids.clientA, w.ids.episodeA, { subjective: "second" }, { session: w.ids.sessionA }));
    expect(error).toMatch(/notes_one_per_session_client/);
  });

  it("won't sign a note that has no text", async () => {
    const { client, episode } = await newEpisode("Blank");
    const note = await draftNote(w.users.clin1, client, episode, { subjective: "   ", objective: "" });
    expect(await errorOf(call(w.users.clin1, "select kashcare.sign_note($1)", [note]))).toBe("note_empty");
  });

  it("records the goals a note addresses when it is signed, and only goals from the same episode", async () => {
    const one = await newEpisode("Goals");
    const other = await newEpisode("Elsewhere");
    const goal = await newGoal(await newPlan(one.episode, one.client), "FICTIONAL-GOAL");
    const foreignGoal = await newGoal(await newPlan(other.episode, other.client), "OTHER-GOAL");

    const bad = await draftNote(w.users.clin1, one.client, one.episode, { subjective: "x", goalIds: [goal, foreignGoal] });
    expect(await errorOf(call(w.users.clin1, "select kashcare.sign_note($1)", [bad]))).toBe("goal_not_in_episode");
    // The failed signing left nothing behind.
    expect((await w.db.query("select 1 from kashcare.note_goal_links where note_id = $1", [bad])).rows).toHaveLength(0);

    const good = await draftNote(w.users.clin1, one.client, one.episode, { subjective: "x", goalIds: [goal] });
    await call(w.users.clin1, "select kashcare.sign_note($1)", [good]);
    expect((await w.db.query("select goal_id from kashcare.note_goal_links where note_id = $1", [good])).rows).toEqual([{ goal_id: goal }]);
  });

  it("locks a signed note, and records a correction as an amendment", async () => {
    const { client, episode } = await newEpisode("Amend");
    const note = await draftNote(w.users.clin1, client, episode, { subjective: "FICTIONAL-ORIGINAL" });
    await call(w.users.clin1, "select kashcare.sign_note($1)", [note]);
    // RLS only lets authors update drafts, so the change matches no rows.
    expect(await affectedAs(w.db, w.users.clin1, "update kashcare.notes set content = '{\"subjective\":\"changed\"}' where id = $1", [note])).toBe(0);

    // An amendment must point at a signed note.
    const draft = await draftNote(w.users.clin1, client, episode, { subjective: "draft" });
    expect(await errorOf(draftNote(w.users.clin1, client, episode, { text: "x" }, { amends: draft }))).toMatch(/amendment must point to a signed note/);

    const amendment = await draftNote(w.users.clin1, client, episode, { text: "FICTIONAL-CORRECTION" }, { amends: note });
    const rows = await rowsAs<{ id: string; amends_note_id: string }>(w.db, w.users.clin1, "select id, amends_note_id from kashcare.list_note_amendments($1)", [note]);
    expect(rows).toEqual([{ id: amendment, amends_note_id: note }]);
    expect(await readsOf(amendment)).toBe(1);
  });

  it("lists note metadata for the care team without logging reads or exposing text", async () => {
    const rows = await rowsAs<Record<string, unknown>>(w.db, w.users.clin1, "select * from kashcare.list_note_summaries($1)", [w.ids.episodeA]);
    const note = rows.find((r) => r.id === w.ids.noteA)!;
    expect(note).toMatchObject({ status: "draft", template: "soap", author_name: "Test clinician", session_id: w.ids.sessionA });
    expect(JSON.stringify(rows)).not.toContain("FICTIONAL-NOTE-TEXT-A");
    expect(await readsOf(w.ids.noteA)).toBe(0);

    for (const outsider of [w.users.clin2, w.users.adminA, w.users.desk, w.users.ownerB]) {
      expect(await errorOf(call(outsider, "select * from kashcare.list_note_summaries($1)", [w.ids.episodeA]))).toBe("not_found");
    }
  });

  it("offers the client's recent sessions for a new note, showing which already have one", async () => {
    const { client, episode } = await newEpisode("Sessions");
    const session = async (hoursAgo: number) => {
      const id = randomUUID();
      await call(w.users.desk,
        `insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at)
         values ($1, $2, $3, now() - make_interval(hours => $4), now() - make_interval(hours => $4) + interval '50 minutes')`,
        [id, w.tenants.A, w.users.clin1.id, hoursAgo]);
      await call(w.users.desk, "insert into kashcare.session_participants (tenant_id, session_id, client_id, episode_id) values ($1, $2, $3, $4)", [w.tenants.A, id, client, episode]);
      return id;
    };
    const written = await session(26);
    const unwritten = await session(2);
    const tooOld = await session(24 * 70);
    const note = await draftNote(w.users.clin1, client, episode, { subjective: "x" }, { session: written });

    const rows = await rowsAs<{ session_id: string; note_id: string | null }>(w.db, w.users.clin1, "select session_id, note_id from kashcare.note_session_options($1)", [episode]);
    expect(rows).toEqual([
      { session_id: unwritten, note_id: null },
      { session_id: written, note_id: note },
    ]);
    expect(rows.some((r) => r.session_id === tooOld)).toBe(false);
    expect(await errorOf(call(w.users.clin2, "select * from kashcare.note_session_options($1)", [episode]))).toBe("not_found");
  });
});

describe("treatment plans", () => {
  it("allows one active plan per episode, and a new one once the old is archived", async () => {
    const { client, episode } = await newEpisode("Plan");
    const plan = await newPlan(episode, client);
    expect(await errorOf(newPlan(episode, client))).toMatch(/treatment_plans_one_active/);
    await call(w.users.clin1, "update kashcare.treatment_plans set status = 'archived' where id = $1", [plan]);
    expect(await newPlan(episode, client)).toBeTruthy();
  });

  it("reads the plan with its goals for the care team only, and logs the read", async () => {
    const { client, episode } = await newEpisode("Read plan");
    const plan = await newPlan(episode, client);
    await newGoal(plan, "FICTIONAL-GOAL-ONE");
    await newGoal(plan, "FICTIONAL-GOAL-TWO");

    const [{ plan: json }] = await rowsAs<{ plan: { id: string; reviewDate: string; goals: { description: string; progress: number; linkedNotes: number }[] } }>(
      w.db, w.users.clin1, "select kashcare.read_treatment_plan($1) as plan", [episode]);
    expect(json.id).toBe(plan);
    expect(json.reviewDate).toBe("2027-02-01");
    expect(json.goals.map((g) => g.description)).toEqual(["FICTIONAL-GOAL-ONE", "FICTIONAL-GOAL-TWO"]);
    expect(json.goals[0]).toMatchObject({ progress: 0, linkedNotes: 0 });
    expect(await readsOf(plan)).toBe(1);

    for (const outsider of [w.users.clin2, w.users.adminA, w.users.desk]) {
      expect(await errorOf(call(outsider, "select kashcare.read_treatment_plan($1)", [episode]))).toBe("not_found");
    }
    // Goal text stays out of reach of plain SELECTs, even for the care team.
    expect(await errorOf(call(w.users.clin1, "select description from kashcare.treatment_goals where plan_id = $1", [plan]))).toMatch(/permission denied/);
  });

  it("returns null when the episode has no plan yet", async () => {
    const { episode } = await newEpisode("No plan");
    expect((await rowsAs<{ plan: unknown }>(w.db, w.users.clin1, "select kashcare.read_treatment_plan($1) as plan", [episode]))[0].plan).toBeNull();
  });

  it("lets the care team update goal progress, and nobody else", async () => {
    const { client, episode } = await newEpisode("Progress");
    const goal = await newGoal(await newPlan(episode, client), "FICTIONAL");
    expect(await affectedAs(w.db, w.users.clin2, "update kashcare.treatment_goals set progress = 90 where id = $1", [goal])).toBe(0);
    expect(await affectedAs(w.db, w.users.clin1, "update kashcare.treatment_goals set progress = 40, status = 'active' where id = $1", [goal])).toBe(1);
    expect(await errorOf(call(w.users.clin1, "update kashcare.treatment_goals set progress = 140 where id = $1", [goal]))).toMatch(/check constraint/);
  });
});

describe("assessments", () => {
  it("scores PHQ-9 and GAD-7 in the database and rejects incomplete answers", async () => {
    const { client, episode } = await newEpisode("Scores");
    const insert = (assessment: string, answers: number[]) =>
      call(w.users.clin1, "insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers) values ($1, $2, $3, $4, $5)", [
        w.tenants.A, client, episode, assessment, JSON.stringify(answers),
      ]);

    await insert(PHQ9, [1, 1, 2, 1, 1, 1, 1, 1, 2]);
    await insert(GAD7, [0, 0, 1, 0, 0, 1, 0]);
    expect(await errorOf(insert(PHQ9, [1, 1, 1]))).toBe("every item must be answered");
    expect(await errorOf(insert(GAD7, [0, 0, 0, 0, 0, 0, 4]))).toBe("answer out of range");

    const rows = await rowsAs<{ id: string; code: string; total_score: number; max_score: number; severity_band: string; administered_by_name: string }>(
      w.db, w.users.clin1, "select * from kashcare.list_episode_assessments($1)", [episode]);
    const phq = rows.find((r) => r.code === "phq9")!;
    const gad = rows.find((r) => r.code === "gad7")!;
    expect(phq).toMatchObject({ total_score: 11, max_score: 27, severity_band: "Moderate", administered_by_name: "Test clinician" });
    expect(gad).toMatchObject({ total_score: 2, max_score: 21, severity_band: "Minimal" });
    expect(await readsOf(phq.id)).toBe(1);

    for (const outsider of [w.users.clin2, w.users.adminA, w.users.desk]) {
      expect(await errorOf(call(outsider, "select * from kashcare.list_episode_assessments($1)", [episode]))).toBe("not_found");
    }
  });

  it("won't let a clinician outside the care team record a result", async () => {
    const { client, episode } = await newEpisode("Outsider");
    expect(
      await errorOf(call(w.users.clin2, "insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers) values ($1, $2, $3, $4, '[0,0,0,0,0,0,0]')", [
        w.tenants.A, client, episode, GAD7,
      ]))
    ).toMatch(/row-level security/);
  });
});

describe("closed episodes are read-only", () => {
  it("refuses new notes, plans, goals and results, but still accepts amendments", async () => {
    const { client, episode } = await newEpisode("Closed");
    const plan = await newPlan(episode, client);
    const signed = await draftNote(w.users.clin1, client, episode, { subjective: "FICTIONAL" });
    await call(w.users.clin1, "select kashcare.sign_note($1)", [signed]);
    await call(w.users.clin1, "select kashcare.close_episode($1, $2)", [episode, "Fictional discharge summary."]);

    expect(await errorOf(draftNote(w.users.clin1, client, episode, { subjective: "late" }))).toMatch(/^episode_closed/);
    expect(await errorOf(newGoal(plan, "late goal"))).toMatch(/^episode_closed/);
    expect(await errorOf(call(w.users.clin1, "update kashcare.treatment_plans set review_date = '2027-03-01' where id = $1", [plan]))).toMatch(/^episode_closed/);
    expect(
      await errorOf(call(w.users.clin1, "insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers) values ($1, $2, $3, $4, '[0,0,0,0,0,0,0]')", [
        w.tenants.A, client, episode, GAD7,
      ]))
    ).toMatch(/^episode_closed/);

    expect(await draftNote(w.users.clin1, client, episode, { text: "FICTIONAL late correction" }, { amends: signed })).toBeTruthy();
  });
});
