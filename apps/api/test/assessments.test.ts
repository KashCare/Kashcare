/**
 * The assessment library and client results through the API, on the real
 * migrations: the database scores, the API checks roles first, RLS and the
 * triggers check again.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import { asUser } from "@kashcare/db/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  assessmentDetailSchema,
  assessmentLibraryResponseSchema,
  assessmentResultSchema,
  clientAssessmentsResponseSchema,
  clientDetailResponseSchema,
} from "@kashcare/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signingKeys, startApi, userClaims, type TestUser } from "./support.js";

const PHQ9 = "00000000-0000-4000-8000-000000000009";
const GAD7 = "00000000-0000-4000-8000-000000000007";
const RSES = "00000000-0000-4000-8000-000000000010";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const get = async (path: string, user: TestUser) => request(server).get(path).set("Authorization", await auth(user));
const post = async (path: string, user: TestUser, body: object) =>
  request(server).post(path).set("Authorization", await auth(user)).send(body);

const practiceA = () => `/v1/practices/${world.tenants.A}`;
const resultsOf = (client: string) => `${practiceA()}/clients/${client}/assessment-results`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;

/** A fictional client of clin1's with one open episode. */
async function newClient(firstName: string) {
  const client = randomUUID();
  const episode = randomUUID();
  await asUser(world.db, world.users.desk, (tx) =>
    tx.query("insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id) values ($1, $2, $3, $4)", [
      client, world.tenants.A, firstName, world.users.clin1.id,
    ]));
  await asUser(world.db, world.users.clin1, (tx) =>
    tx.query("insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
      episode, world.tenants.A, client, world.users.clin1.id,
    ]));
  return { client, episode };
}

beforeAll(async () => {
  world = await buildWorld();
  keys = await signingKeys();
  ({ app, server } = await startApi(world.db, keys.verifier));
});
afterAll(async () => {
  await app.close();
  await world.db.close();
});

describe("the library", () => {
  it("lists the built-in scales with their sources, licence position and scoring range", async () => {
    const res = await get(`${practiceA()}/assessments`, world.users.clin1);
    expect(res.status).toBe(200);
    const { assessments } = assessmentLibraryResponseSchema.parse(res.body);
    expect(assessments.map((a) => a.shortName)).toEqual(["GAD-7", "PHQ-9", "Rosenberg"]);
    const rses = assessments.find((a) => a.code === "rses")!;
    expect(rses).toMatchObject({ itemCount: 10, minScore: 0, maxScore: 30, hasBands: false, builtIn: true, licenceReviewed: false });
    expect(rses.sourceUrl).toMatch(/^https:\/\/socy\.umd\.edu\//);
    expect(assessments.find((a) => a.code === "phq9")).toMatchObject({ maxScore: 27, hasBands: true });
  });

  it("lets front desk browse the library, and hides it from other practices", async () => {
    expect((await get(`${practiceA()}/assessments`, world.users.desk)).status).toBe(200);
    const res = await get(`${practiceA()}/assessments`, world.users.ownerB);
    expect(res.status).toBe(404);
    expect(codeOf(res.body)).toBe("practice_not_found");
  });

  it("returns one scale in full: items, options, reversed items, bands and flagged items", async () => {
    const rses = assessmentDetailSchema.parse((await get(`${practiceA()}/assessments/${RSES}`, world.users.clin1)).body);
    expect(rses.items).toHaveLength(10);
    expect(rses.reverseItems).toEqual([3, 5, 8, 9, 10]);
    expect(rses.bands).toEqual([]);
    expect(rses.options.map((o) => o.label)).toEqual(["Strongly agree", "Agree", "Disagree", "Strongly disagree"]);

    const phq = assessmentDetailSchema.parse((await get(`${practiceA()}/assessments/${PHQ9}`, world.users.clin1)).body);
    expect(phq.flagItems).toEqual([{ item: 9, atLeast: 1 }]);
    expect(phq.bands.map((b) => b.label)).toEqual(["Minimal", "Mild", "Moderate", "Moderately severe", "Severe"]);

    const missing = await get(`${practiceA()}/assessments/${randomUUID()}`, world.users.clin1);
    expect(missing.status).toBe(404);
    expect(codeOf(missing.body)).toBe("assessment_not_found");
  });
});

describe("client detail", () => {
  it("returns the client and their episodes, and logs the read", async () => {
    const { client, episode } = await newClient("Detail");
    const res = await get(`${practiceA()}/clients/${client}`, world.users.clin1);
    expect(res.status).toBe(200);
    const body = clientDetailResponseSchema.parse(res.body);
    expect(body.client).toMatchObject({ id: client, name: "Detail", status: "active" });
    expect(body.episodes).toEqual([expect.objectContaining({ id: episode, status: "open", canOpen: true, endDate: null })]);
    expect(body.episodes[0].startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Only the fields the app shows.
    expect(Object.keys(body.client).sort()).toEqual(["clinicianName", "code", "id", "name", "status"]);
    const reads = await world.db.query("select 1 from kashcare.audit_events where entity_id = $1 and action = 'read'", [client]);
    expect(reads.rows.length).toBe(1);
  });

  it("doesn't find a client through another practice's address", async () => {
    const wrongPractice = await get(`${practiceA()}/clients/${world.ids.clientB}`, world.users.ownerA);
    expect(wrongPractice.status).toBe(404);
    expect(codeOf(wrongPractice.body)).toBe("client_not_found");
    const outsider = await get(`${practiceA()}/clients/${world.ids.clientA}`, world.users.ownerB);
    expect(outsider.status).toBe(404);
  });
});

describe("recording results", () => {
  it("records a Rosenberg result scored by the database, with no band", async () => {
    const { client, episode } = await newClient("Rosenberg");
    const res = await post(resultsOf(client), world.users.clin1, {
      episodeId: episode, assessmentId: RSES, answers: [3, 3, 0, 3, 0, 3, 3, 0, 0, 0],
    });
    expect(res.status).toBe(201);
    expect(assessmentResultSchema.parse(res.body)).toMatchObject({
      code: "rses", shortName: "Rosenberg", totalScore: 30, maxScore: 30, severityBand: null, flaggedItems: [], episodeId: episode,
    });
  });

  it("ignores any score the caller sends and flags PHQ-9 item 9", async () => {
    const { client, episode } = await newClient("Flagged");
    const res = await post(resultsOf(client), world.users.clin1, {
      episodeId: episode, assessmentId: PHQ9, answers: [0, 0, 0, 0, 0, 0, 0, 0, 2], totalScore: 99, severityBand: "Minimal",
    });
    expect(res.status).toBe(201);
    expect(assessmentResultSchema.parse(res.body)).toMatchObject({ totalScore: 2, severityBand: "Minimal", flaggedItems: [9] });
  });

  it("lists a client's results newest first", async () => {
    const { client, episode } = await newClient("History");
    await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: [1, 1, 1, 1, 1, 1, 1] });
    await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: [0, 0, 0, 0, 0, 0, 1] });
    const { results } = clientAssessmentsResponseSchema.parse((await get(resultsOf(client), world.users.clin1)).body);
    expect(results.map((r) => r.totalScore)).toEqual([1, 7]);
  });

  it("explains answers the scale won't accept", async () => {
    const { client, episode } = await newClient("Invalid");
    const cases: [number[], number, string][] = [
      [[0, 0, 0], 422, "answers_incomplete"],
      [[0, 0, 0, 0, 0, 0, 4], 422, "answer_out_of_range"],
    ];
    for (const [answers, status, code] of cases) {
      const res = await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers });
      expect(res.status, code).toBe(status);
      expect(codeOf(res.body)).toBe(code);
      expect(res.body.error.message).not.toMatch(/out of range|must be answered/);
    }
    const malformed = await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: ["a"] });
    expect(malformed.status).toBe(400);
    expect(codeOf(malformed.body)).toBe("invalid_request");
  });

  it("refuses an episode that belongs to another client", async () => {
    const first = await newClient("First");
    const second = await newClient("Second");
    const res = await post(resultsOf(first.client), world.users.clin1, { episodeId: second.episode, assessmentId: GAD7, answers: [0, 0, 0, 0, 0, 0, 0] });
    expect(res.status).toBe(422);
  });

  it("refuses closed episodes", async () => {
    const { client, episode } = await newClient("Closed");
    await asUser(world.db, world.users.clin1, (tx) => tx.query("select kashcare.close_episode($1, $2)", [episode, "Fictional discharge summary."]));
    const res = await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: [0, 0, 0, 0, 0, 0, 0] });
    expect(res.status).toBe(403);
    expect(codeOf(res.body)).toBe("episode_closed");
  });

  it("only lets clinicians on the care team record or read results", async () => {
    const { client, episode } = await newClient("Team");
    const body = { episodeId: episode, assessmentId: GAD7, answers: [0, 0, 0, 0, 0, 0, 0] };
    // Not a clinician: stopped by the API's role check.
    for (const user of [world.users.desk, world.users.adminA, world.users.ownerA]) {
      expect((await post(resultsOf(client), user, body)).status).toBe(403);
      expect((await get(resultsOf(client), user)).status).toBe(403);
    }
    // A clinician, but not on this client's care team: stopped by the database.
    expect((await post(resultsOf(client), world.users.clin2, body)).status).toBe(403);
    expect((await get(resultsOf(client), world.users.clin2)).status).toBe(404);
    // Another practice entirely.
    expect((await post(resultsOf(client), world.users.ownerB, body)).status).toBe(404);
  });
});

describe("removing results", () => {
  it("removes a result entered in error, with a reason, and keeps it out of the list", async () => {
    const { client, episode } = await newClient("Remove");
    const created = assessmentResultSchema.parse(
      (await post(resultsOf(client), world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: [1, 0, 0, 0, 0, 0, 0] })).body);

    const tooShort = await post(`${resultsOf(client)}/${created.id}/remove`, world.users.clin1, { reason: "x" });
    expect(tooShort.status).toBe(400);

    const outsider = await post(`${resultsOf(client)}/${created.id}/remove`, world.users.clin2, { reason: "Not mine to remove" });
    expect(outsider.status).toBe(404);

    const removed = await post(`${resultsOf(client)}/${created.id}/remove`, world.users.clin1, { reason: "Entered for the wrong client (fictional)" });
    expect(removed.status).toBe(204);
    const { results } = clientAssessmentsResponseSchema.parse((await get(resultsOf(client), world.users.clin1)).body);
    expect(results).toEqual([]);

    const again = await post(`${resultsOf(client)}/${created.id}/remove`, world.users.clin1, { reason: "Second attempt" });
    expect(again.status).toBe(404);
  });

  it("won't remove a result through another client's address", async () => {
    const first = await newClient("Owner");
    const other = await newClient("Other");
    const created = assessmentResultSchema.parse(
      (await post(resultsOf(first.client), world.users.clin1, { episodeId: first.episode, assessmentId: GAD7, answers: [1, 0, 0, 0, 0, 0, 0] })).body);
    const res = await post(`${resultsOf(other.client)}/${created.id}/remove`, world.users.clin1, { reason: "Wrong address" });
    expect(res.status).toBe(404);
    expect(clientAssessmentsResponseSchema.parse((await get(resultsOf(first.client), world.users.clin1)).body).results).toHaveLength(1);
  });
});
