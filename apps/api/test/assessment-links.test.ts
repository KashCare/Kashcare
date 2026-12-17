/**
 * Assessment links and reports through the API, on the real migrations.
 * Clinicians make and cancel links; clients open and submit them without an
 * account, as `anon`; reports are recorded as exports.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import { asUser } from "@kashcare/db/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  assessmentLinkCreatedSchema,
  assessmentReportResponseSchema,
  clientAssessmentLinksResponseSchema,
  clientAssessmentsResponseSchema,
  linkFormSchema,
} from "@kashcare/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { silenceLogs } from "../src/common/log.js";
import { signingKeys, startApi, userClaims, type TestUser } from "./support.js";

const PHQ9 = "00000000-0000-4000-8000-000000000009";
const GAD7 = "00000000-0000-4000-8000-000000000007";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const get = async (path: string, user: TestUser) => request(server).get(path).set("Authorization", await auth(user));
const post = async (path: string, user: TestUser, body: object) => request(server).post(path).set("Authorization", await auth(user)).send(body);
const publicPost = (path: string, body: object) => request(server).post(`/v1/public/assessment-links/${path}`).send(body);

const clientBase = (client: string) => `/v1/practices/${world.tenants.A}/clients/${client}`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;

async function newClient(firstName: string) {
  const client = randomUUID();
  const episode = randomUUID();
  await asUser(world.db, world.users.desk, (tx) =>
    tx.query("insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id) values ($1, $2, $3, 'Hiddensurname', $4)", [
      client, world.tenants.A, firstName, world.users.clin1.id,
    ]));
  await asUser(world.db, world.users.clin1, (tx) =>
    tx.query("insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
      episode, world.tenants.A, client, world.users.clin1.id,
    ]));
  return { client, episode };
}

async function makeLink(client: string, episode: string, assessmentId = PHQ9) {
  const res = await post(`${clientBase(client)}/assessment-links`, world.users.clin1, { episodeId: episode, assessmentId });
  expect(res.status).toBe(201);
  return assessmentLinkCreatedSchema.parse(res.body);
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

describe("making and listing links", () => {
  it("returns the secret once and lists the link as waiting, without the secret", async () => {
    const { client, episode } = await newClient("Make");
    const link = await makeLink(client, episode);
    expect(link.token).toMatch(/^[0-9a-f]{64}$/);
    const res = await get(`${clientBase(client)}/assessment-links`, world.users.clin1);
    const { links } = clientAssessmentLinksResponseSchema.parse(res.body);
    expect(links).toEqual([expect.objectContaining({ id: link.id, status: "waiting", shortName: "PHQ-9", resultId: null })]);
    expect(JSON.stringify(res.body)).not.toContain(link.token);
  });

  it("only lets clinicians on the care team make links, for this client's episodes", async () => {
    const { client, episode } = await newClient("Who");
    const body = { episodeId: episode, assessmentId: PHQ9 };
    expect((await post(`${clientBase(client)}/assessment-links`, world.users.desk, body)).status).toBe(403);
    expect((await post(`${clientBase(client)}/assessment-links`, world.users.clin2, body)).status).toBe(404);
    expect((await post(`${clientBase(client)}/assessment-links`, world.users.ownerB, body)).status).toBe(404);

    const other = await newClient("Other");
    const wrongEpisode = await post(`${clientBase(client)}/assessment-links`, world.users.clin1, { episodeId: other.episode, assessmentId: PHQ9 });
    expect(wrongEpisode.status).toBe(404);
    expect(codeOf(wrongEpisode.body)).toBe("episode_not_found");
  });

  it("cancels a waiting link once, and only through the right client", async () => {
    const { client, episode } = await newClient("Cancel");
    const other = await newClient("Elsewhere");
    const link = await makeLink(client, episode);
    expect((await post(`${clientBase(other.client)}/assessment-links/${link.id}/cancel`, world.users.clin1, {})).status).toBe(404);
    expect((await post(`${clientBase(client)}/assessment-links/${link.id}/cancel`, world.users.clin1, {})).status).toBe(204);
    const again = await post(`${clientBase(client)}/assessment-links/${link.id}/cancel`, world.users.clin1, {});
    expect(again.status).toBe(422);
    expect(codeOf(again.body)).toBe("link_not_waiting");
    expect((await publicPost("open", { token: link.token })).status).toBe(404);
  });
});

describe("completing a link without an account", () => {
  it("opens with the practice name and the scale, and nothing about the client", async () => {
    const { client, episode } = await newClient("Secretname");
    const link = await makeLink(client, episode);
    const res = await publicPost("open", { token: link.token });
    expect(res.status).toBe(200);
    const form = linkFormSchema.parse(res.body);
    expect(form).toMatchObject({ practiceName: "Fictional Clinic A", shortName: "PHQ-9" });
    expect(form.items).toHaveLength(9);
    expect(JSON.stringify(res.body)).not.toMatch(/Secretname|Hiddensurname|Minimal|bands/);
  });

  it("records the answers once, scored by the database, and marks the result as from a link", async () => {
    const { client, episode } = await newClient("Submit");
    const link = await makeLink(client, episode);
    expect((await publicPost("submit", { token: link.token, answers: [0, 0, 1, 0, 0, 1, 0, 0, 1], totalScore: 0 })).status).toBe(204);

    const { results } = clientAssessmentsResponseSchema.parse((await get(`${clientBase(client)}/assessment-results`, world.users.clin1)).body);
    expect(results).toEqual([expect.objectContaining({ totalScore: 3, severityBand: "Minimal", flaggedItems: [9], viaLink: true, administeredByName: "Test clinician" })]);

    const second = await publicPost("submit", { token: link.token, answers: Array(9).fill(0) });
    expect(second.status).toBe(404);
    expect(codeOf(second.body)).toBe("link_unavailable");
  });

  it("gives one answer for every unusable link, and a clear one for bad answers", async () => {
    const unknown = await publicPost("open", { token: "c".repeat(64) });
    expect(unknown.status).toBe(404);
    expect(apiErrorSchema.parse(unknown.body).error).toMatchObject({ code: "link_unavailable", message: expect.stringMatching(/Ask your clinician for a new one/) });
    expect((await publicPost("open", { token: "short" })).status).toBe(400);

    const { client, episode } = await newClient("Answers");
    const link = await makeLink(client, episode, GAD7);
    const incomplete = await publicPost("submit", { token: link.token, answers: [0, 0] });
    expect(incomplete.status).toBe(422);
    expect(codeOf(incomplete.body)).toBe("answers_incomplete");
    expect((await publicPost("open", { token: link.token })).status).toBe(200);
  });

  it("runs as anon even if a signed-in user calls it", async () => {
    const { client, episode } = await newClient("Anon");
    const link = await makeLink(client, episode, GAD7);
    const res = await request(server)
      .post("/v1/public/assessment-links/submit")
      .set("Authorization", await auth(world.users.clin2))
      .send({ token: link.token, answers: Array(7).fill(1) });
    expect(res.status).toBe(204);
    const { results } = clientAssessmentsResponseSchema.parse((await get(`${clientBase(client)}/assessment-results`, world.users.clin1)).body);
    // Credited to the clinician who sent the link, not to the caller.
    expect(results[0].administeredById).toBe(world.users.clin1.id);
  });

  it("never writes the secret to the logs", async () => {
    const { client, episode } = await newClient("Logs");
    const link = await makeLink(client, episode);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    const errors = vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    silenceLogs(false);
    try {
      await publicPost("open", { token: link.token });
      await publicPost("submit", { token: link.token, answers: Array(9).fill(0) });
    } finally {
      silenceLogs(true);
      spy.mockRestore();
      errors.mockRestore();
    }
    expect(lines.join("\n")).not.toContain(link.token);
  });
});

describe("reports", () => {
  it("returns the report and records it as an export", async () => {
    const { client, episode } = await newClient("Report");
    await post(`${clientBase(client)}/assessment-results`, world.users.clin1, { episodeId: episode, assessmentId: GAD7, answers: [1, 1, 1, 1, 1, 1, 1] });
    const res = await get(`${clientBase(client)}/assessment-report`, world.users.clin1);
    expect(res.status).toBe(200);
    const report = assessmentReportResponseSchema.parse(res.body);
    expect(report).toMatchObject({ practiceName: "Fictional Clinic A", client: { id: client, name: "Report Hiddensurname" } });
    expect(report.results.map((r) => r.totalScore)).toEqual([7]);
    const exports = await world.db.query("select 1 from kashcare.audit_events where entity_id = $1 and action = 'export'", [client]);
    expect(exports.rows).toHaveLength(1);
  });

  it("is only for the client's clinicians", async () => {
    const { client } = await newClient("ReportAccess");
    expect((await get(`${clientBase(client)}/assessment-report`, world.users.desk)).status).toBe(403);
    expect((await get(`${clientBase(client)}/assessment-report`, world.users.clin2)).status).toBe(404);
  });
});

describe("rate limits", () => {
  it("limits public link requests per address", async () => {
    let last = 0;
    for (let i = 0; i < 32; i += 1) last = (await publicPost("open", { token: "d".repeat(64) })).status;
    expect(last).toBe(429);
  });
});
