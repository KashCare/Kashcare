/**
 * Assessment library: library details, the Rosenberg scale and reverse
 * scoring, flagged items, well-formed definitions, versions frozen once used,
 * retired versions, and a client's results across episodes.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asService, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
const PHQ9 = "00000000-0000-4000-8000-000000000009";
const GAD7 = "00000000-0000-4000-8000-000000000007";
const RSES = "00000000-0000-4000-8000-000000000010";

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

const record = (client: string, episode: string, assessment: string, answers: number[], user = w.users.clin1) =>
  call(user,
    "insert into kashcare.assessment_results (tenant_id, client_id, episode_id, assessment_id, answers) values ($1, $2, $3, $4, $5) returning id",
    [w.tenants.A, client, episode, assessment, JSON.stringify(answers)]
  ).then((result) => (result.rows[0] as { id: string }).id);

type HistoryRow = {
  id: string;
  code: string;
  short_name: string;
  total_score: number;
  min_score: number;
  max_score: number;
  severity_band: string | null;
  flagged_items: number[];
  episode_id: string;
};

const history = (user: TestUser, client: string, result: string | null = null, tenant = w.tenants.A) =>
  rowsAs<HistoryRow>(w.db, user, "select * from kashcare.list_client_assessments($1, $2, $3)", [tenant, client, result]);

const readsOf = async (entityId: string) =>
  (await w.db.query("select 1 from kashcare.audit_events where entity_id = $1 and action = 'read'", [entityId])).rows.length;

const customScale = (overrides: { items?: unknown; scoring?: unknown; flags?: unknown } = {}) =>
  call(w.users.clin1,
    `insert into kashcare.assessments (tenant_id, type, code, name, items, scoring)
     values ($1, 'custom', $2, 'Fictional check-in', $3, $4) returning id`,
    [
      w.tenants.A,
      `fictional_${randomUUID().slice(0, 8)}`,
      JSON.stringify(overrides.items ?? [{ id: "a", text: "Fictional item one" }, { id: "b", text: "Fictional item two" }]),
      JSON.stringify(overrides.scoring ?? {
        min: 0, max: 2, stem: "Fictional stem",
        options: [{ value: 0, label: "No" }, { value: 1, label: "Sometimes" }, { value: 2, label: "Yes" }],
      }),
    ]
  ).then((result) => (result.rows[0] as { id: string }).id);

describe("the built-in library", () => {
  it("carries library details, sources and an unreviewed licence for each scale", async () => {
    const rows = await rowsAs<{ code: string; type: string; short_name: string; source_url: string; licence_note: string; licence_reviewed_at: string | null }>(
      w.db, w.users.clin1, "select code, type::text, short_name, source_url, licence_note, licence_reviewed_at from kashcare.assessments where tenant_id is null order by code");
    expect(rows.map((r) => [r.code, r.type, r.short_name])).toEqual([
      ["gad7", "gad7", "GAD-7"],
      ["phq9", "phq9", "PHQ-9"],
      ["rses", "standard", "Rosenberg"],
    ]);
    for (const row of rows) {
      expect(row.source_url).toMatch(/^https:\/\//);
      expect(row.licence_note).toMatch(/Needs legal review/);
      expect(row.licence_reviewed_at).toBeNull();
    }
  });

  it("has Rosenberg exactly as the University of Maryland publishes it, with no bands", async () => {
    const [row] = await rowsAs<{ items: { text: string }[]; scoring: { reverse: number[]; bands?: unknown; options: { value: number; label: string }[] } }>(
      w.db, w.users.clin1, "select items, scoring from kashcare.assessments where id = $1", [RSES]);
    expect(row.items).toHaveLength(10);
    expect(row.items[0].text).toBe("I feel that I'm a person of worth, at least on an equal plane with others.");
    expect(row.items[2].text).toBe("All in all, I am inclined to feel that I am a failure.");
    expect(row.items[9].text).toBe("At times I think I am no good at all.");
    expect(row.scoring.reverse).toEqual([3, 5, 8, 9, 10]);
    expect(row.scoring.bands).toBeUndefined();
    expect(row.scoring.options.map((o) => [o.label, o.value])).toEqual([
      ["Strongly agree", 3], ["Agree", 2], ["Disagree", 1], ["Strongly disagree", 0],
    ]);
  });

  it("can't be edited by practice staff, and staff can't mark a licence as reviewed", async () => {
    for (const user of [w.users.clin1, w.users.ownerA]) {
      expect(await errorOf(call(user, "update kashcare.assessments set licence_reviewed_at = now() where id = $1", [RSES]))).toMatch(/permission denied/);
      const updated = await call(user, "update kashcare.assessments set name = 'Changed' where id = $1", [RSES]);
      expect(updated.affectedRows ?? 0).toBe(0);
    }
  });
});

describe("scoring", () => {
  it("scores Rosenberg with items 3, 5, 8, 9 and 10 reversed, as the publisher instructs", async () => {
    const { client, episode } = await newEpisode("Rosenberg");
    const allStronglyAgree = await record(client, episode, RSES, Array(10).fill(3));
    const allStronglyDisagree = await record(client, episode, RSES, Array(10).fill(0));
    // Strongly agree on positive items, strongly disagree on reversed ones: the highest total.
    const highest = await record(client, episode, RSES, [3, 3, 0, 3, 0, 3, 3, 0, 0, 0]);

    const rows = await history(w.users.clin1, client);
    const total = (id: string) => rows.find((r) => r.id === id)!;
    expect(total(allStronglyAgree)).toMatchObject({ total_score: 15, min_score: 0, max_score: 30, severity_band: null });
    expect(total(allStronglyDisagree)).toMatchObject({ total_score: 15, severity_band: null });
    expect(total(highest)).toMatchObject({ total_score: 30, severity_band: null });
    expect(await errorOf(record(client, episode, RSES, Array(10).fill(4)))).toBe("answer out of range");
    expect(await errorOf(record(client, episode, RSES, Array(9).fill(1)))).toBe("every item must be answered");
  });

  it("still scores PHQ-9 and GAD-7 into their published bands", async () => {
    const { client, episode } = await newEpisode("Bands");
    const phq = await record(client, episode, PHQ9, [2, 2, 2, 2, 2, 2, 2, 2, 0]);
    const gad = await record(client, episode, GAD7, [3, 3, 3, 3, 3, 0, 0]);
    const rows = await history(w.users.clin1, client);
    expect(rows.find((r) => r.id === phq)).toMatchObject({ total_score: 16, max_score: 27, severity_band: "Moderately severe" });
    expect(rows.find((r) => r.id === gad)).toMatchObject({ total_score: 15, max_score: 21, severity_band: "Severe" });
  });
});

describe("flagged items", () => {
  it("flags PHQ-9 item 9 when answered above 'Not at all', and nothing else", async () => {
    const { client, episode } = await newEpisode("Flags");
    const flagged = await record(client, episode, PHQ9, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    const clear = await record(client, episode, PHQ9, [3, 3, 3, 3, 3, 3, 3, 3, 0]);
    const gad = await record(client, episode, GAD7, [3, 3, 3, 3, 3, 3, 3]);
    const rows = await history(w.users.clin1, client);
    expect(rows.find((r) => r.id === flagged)!.flagged_items).toEqual([9]);
    expect(rows.find((r) => r.id === clear)!.flagged_items).toEqual([]);
    expect(rows.find((r) => r.id === gad)!.flagged_items).toEqual([]);
  });
});

describe("a client's results", () => {
  it("lists results across the client's episodes, newest first, and logs each read", async () => {
    const { client, episode } = await newEpisode("History");
    const second = randomUUID();
    await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
      second, w.tenants.A, client, w.users.clin1.id,
    ]);
    const first = await record(client, episode, GAD7, [1, 1, 1, 1, 1, 1, 1]);
    const later = await record(client, second, GAD7, [0, 0, 0, 0, 0, 0, 0]);

    const rows = await history(w.users.clin1, client);
    expect(rows.map((r) => r.id)).toEqual([later, first]);
    expect(new Set(rows.map((r) => r.episode_id))).toEqual(new Set([episode, second]));
    expect(await readsOf(first)).toBe(1);

    const one = await history(w.users.clin1, client, later);
    expect(one.map((r) => r.id)).toEqual([later]);
    expect(await readsOf(later)).toBe(2);
    expect(await readsOf(first)).toBe(1);
  });

  it("hides the client from other practices and from clinicians outside the care team", async () => {
    const { client, episode } = await newEpisode("Private");
    await record(client, episode, GAD7, [1, 0, 0, 0, 0, 0, 0]);
    for (const outsider of [w.users.clin2, w.users.ownerB, w.users.ownerC]) {
      expect(await errorOf(history(outsider, client))).toBe("not_found");
    }
    // The right client under another practice's id is not found either.
    expect(await errorOf(history(w.users.clin1, client, null, w.tenants.B))).toBe("not_found");
  });

  it("shows staff who aren't assigned to an episode none of its results", async () => {
    const { client, episode } = await newEpisode("Staff");
    await record(client, episode, GAD7, [1, 0, 0, 0, 0, 0, 0]);
    for (const staff of [w.users.desk, w.users.adminA, w.users.ownerA]) {
      const rows = await history(staff, client).catch(() => []);
      expect(rows).toEqual([]);
    }
  });

  it("leaves out removed results", async () => {
    const { client, episode } = await newEpisode("Removed");
    const result = await record(client, episode, GAD7, [1, 0, 0, 0, 0, 0, 0]);
    await call(w.users.clin1, "select kashcare.soft_delete('assessment_results', $1, $2)", [result, "Entered for the wrong client (fictional)"]);
    expect(await history(w.users.clin1, client)).toEqual([]);
  });
});

describe("scale definitions", () => {
  it("accepts a well-formed practice scale and rejects malformed ones", async () => {
    expect(await customScale()).toBeTruthy();
    const options = [{ value: 0, label: "No" }, { value: 1, label: "Yes" }];
    const cases: [string, Parameters<typeof customScale>[0]][] = [
      ["assessment_items_invalid", { items: [{ id: "a", text: " " }] }],
      ["assessment_items_invalid", { items: [{ id: "a", text: "One" }, { id: "a", text: "Two" }] }],
      ["assessment_scoring_invalid", { scoring: { min: 0, options } }],
      ["assessment_scoring_invalid", { scoring: { min: 2, max: 1, options } }],
      ["assessment_options_invalid", { scoring: { min: 0, max: 2, options } }],
      ["assessment_options_invalid", { scoring: { min: 0, max: 1, options: [{ value: 0, label: "No" }, { value: 0, label: "Also no" }] } }],
      ["assessment_reverse_invalid", { scoring: { min: 0, max: 1, options, reverse: [3] } }],
      ["assessment_bands_invalid", { scoring: { min: 0, max: 1, options, bands: [{ min: 2, max: 1, label: "Odd" }] } }],
    ];
    for (const [message, overrides] of cases) {
      expect(await errorOf(customScale(overrides))).toBe(message);
    }
  });

  it("freezes a version's items and scoring once it has results, but not its library details", async () => {
    const scale = await customScale();
    const { client, episode } = await newEpisode("Frozen");
    // Before any results the practice can still fix its own draft.
    await call(w.users.clin1, `update kashcare.assessments set items = '[{"id":"a","text":"Fixed item"},{"id":"b","text":"Fictional item two"}]' where id = $1`, [scale]);
    await record(client, episode, scale, [1, 2]);

    expect(await errorOf(call(w.users.clin1, `update kashcare.assessments set items = '[{"id":"a","text":"Changed"},{"id":"b","text":"Fictional item two"}]' where id = $1`, [scale])))
      .toBe("assessment_in_use");
    expect(await errorOf(asService(w.db, (tx) => tx.query(`update kashcare.assessments set scoring = jsonb_set(scoring, '{reverse}', '[1]') where id = $1`, [PHQ9]))))
      .toBe("assessment_in_use");
    await asService(w.db, (tx) => tx.query("update kashcare.assessments set description = description where id = $1", [PHQ9]));
  });

  it("refuses new results on a retired version but keeps the old ones", async () => {
    const scale = await customScale();
    const { client, episode } = await newEpisode("Retired");
    const kept = await record(client, episode, scale, [0, 1]);
    await asService(w.db, (tx) => tx.query("update kashcare.assessments set retired_at = now() where id = $1", [scale]));
    expect(await errorOf(record(client, episode, scale, [0, 1]))).toBe("assessment_retired");
    expect((await history(w.users.clin1, client)).map((r) => r.id)).toEqual([kept]);
  });

  it("keeps a practice's own scales away from other practices", async () => {
    const scale = await customScale();
    expect(await rowsAs(w.db, w.users.ownerB, "select id from kashcare.assessments where id = $1", [scale])).toEqual([]);
  });
});
