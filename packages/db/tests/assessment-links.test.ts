/**
 * Assessment links: clients complete an assessment without an account.
 * The secret is never stored, a link works once, expires, can be cancelled,
 * reveals nothing about the client, and every refusal looks the same.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
const PHQ9 = "00000000-0000-4000-8000-000000000009";
const GAD7 = "00000000-0000-4000-8000-000000000007";

beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const sha256 = (value: string) => createHash("sha256").update(value).digest();

async function newEpisode(firstName: string) {
  const client = randomUUID();
  const episode = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id) values ($1, $2, $3, 'Hiddensurname', $4)", [
    client, w.tenants.A, firstName, w.users.clin1.id,
  ]);
  await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id) values ($1, $2, $3, $4)", [
    episode, w.tenants.A, client, w.users.clin1.id,
  ]);
  return { client, episode };
}

type Link = { id: string; token: string; expires_at: Date };
const createLink = (episode: string, assessment = PHQ9, user = w.users.clin1, days: number | null = null) =>
  rowsAs<Link>(w.db, user, "select * from kashcare.create_assessment_link($1, $2, coalesce($3, 7))", [episode, assessment, days]).then((rows) => rows[0]);

const open = (token: string) =>
  asAnon(w.db, async (tx) => (await tx.query<{ practice_name: string; short_name: string; stem: string; items: { id: string; text: string }[]; options: { value: number; label: string }[] }>(
    "select * from kashcare_links.open($1)", [token])).rows[0]);
const submit = (token: string, answers: unknown) =>
  asAnon(w.db, (tx) => tx.query("select kashcare_links.submit($1, $2)", [token, JSON.stringify(answers)]));

const linksOf = (client: string, user = w.users.clin1) =>
  rowsAs<{ id: string; status: string; result_id: string | null; short_name: string }>(w.db, user, "select * from kashcare.list_client_assessment_links($1, $2)", [w.tenants.A, client]);

describe("making a link", () => {
  it("returns a 64-character secret once and stores only its hash", async () => {
    const { episode } = await newEpisode("Hash");
    const link = await createLink(episode);
    expect(link.token).toMatch(/^[0-9a-f]{64}$/);
    const days = (new Date(link.expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);

    const { rows } = await w.db.query<{ row: string; token_hash: Uint8Array }>("select to_jsonb(l)::text as row, token_hash from kashcare.assessment_links l where id = $1", [link.id]);
    expect(rows[0].row).not.toContain(link.token);
    expect(Buffer.from(rows[0].token_hash).equals(sha256(link.token))).toBe(true);
  });

  it("makes a different secret every time", async () => {
    const { episode } = await newEpisode("Unique");
    const tokens = new Set<string>();
    for (let i = 0; i < 5; i += 1) tokens.add((await createLink(episode)).token);
    expect(tokens.size).toBe(5);
  });

  it("is only for clinicians assigned to an open episode, with a scale the practice can use", async () => {
    const { episode } = await newEpisode("Rules");
    for (const user of [w.users.clin2, w.users.desk, w.users.adminA, w.users.ownerB]) {
      expect(await errorOf(createLink(episode, PHQ9, user))).toBe("not_found");
    }
    expect(await errorOf(createLink(episode, randomUUID()))).toBe("assessment_unavailable");
    expect(await errorOf(createLink(episode, PHQ9, w.users.clin1, 31))).toBe("link_validity_invalid");

    const closed = await newEpisode("Closed");
    await call(w.users.clin1, "select kashcare.close_episode($1, $2)", [closed.episode, "Fictional discharge summary."]);
    expect(await errorOf(createLink(closed.episode))).toBe("episode_closed");
  });

  it("keeps link rows away from everyone except through the functions", async () => {
    const { episode } = await newEpisode("Hidden");
    await createLink(episode);
    expect(await errorOf(call(w.users.clin1, "select * from kashcare.assessment_links"))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select * from kashcare.assessment_links")))).toMatch(/permission denied/);
  });

  it("is logged, without the secret", async () => {
    const { episode } = await newEpisode("Logged");
    const link = await createLink(episode);
    const { rows } = await w.db.query<{ actor_id: string; row: string }>(
      "select actor_id, to_jsonb(a)::text as row from kashcare.audit_events a where entity_id = $1 and action = 'create'", [link.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(w.users.clin1.id);
    expect(rows[0].row).not.toContain(link.token);
  });
});

describe("opening a link (no account)", () => {
  it("shows the practice name and the scale, and nothing about the client", async () => {
    const { episode } = await newEpisode("Secretname");
    const link = await createLink(episode);
    const form = await open(link.token);
    expect(form.practice_name).toBeTruthy();
    expect(form.short_name).toBe("PHQ-9");
    expect(form.stem).toMatch(/Over the last 2 weeks/);
    expect(form.items).toHaveLength(9);
    expect(form.options.map((o) => o.label)).toEqual(["Not at all", "Several days", "More than half the days", "Nearly every day"]);
    const everything = JSON.stringify(form);
    expect(everything).not.toMatch(/Secretname|Hiddensurname|bands|Minimal|Severe/);
  });

  it("gives the same answer for every link that can't be used", async () => {
    expect(await errorOf(open("not-a-token"))).toBe("link_unavailable");
    expect(await errorOf(open("a".repeat(64)))).toBe("link_unavailable");
    expect(await errorOf(open(""))).toBe("link_unavailable");
  });

  it("can't be called by signed-in users", async () => {
    const { episode } = await newEpisode("SignedIn");
    const link = await createLink(episode);
    expect(await errorOf(call(w.users.clin1, "select * from kashcare_links.open($1)", [link.token]))).toMatch(/permission denied/);
  });
});

describe("submitting a link (no account)", () => {
  it("records a scored result as the sending clinician, once", async () => {
    const { client, episode } = await newEpisode("Submit");
    const link = await createLink(episode);
    await submit(link.token, [1, 1, 1, 1, 1, 1, 1, 1, 2]);

    const results = await rowsAs<{ id: string; total_score: number; severity_band: string; administered_by: string; flagged_items: number[] }>(
      w.db, w.users.clin1, "select * from kashcare.list_client_assessments($1, $2)", [w.tenants.A, client]);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ total_score: 10, severity_band: "Moderate", administered_by: w.users.clin1.id, flagged_items: [9] });

    const [listed] = await linksOf(client);
    expect(listed).toMatchObject({ status: "completed", result_id: results[0].id, short_name: "PHQ-9" });

    expect(await errorOf(submit(link.token, [0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("link_unavailable");
    expect(await errorOf(open(link.token))).toBe("link_unavailable");
  });

  it("refuses invalid answers and leaves the link usable", async () => {
    const { episode } = await newEpisode("Invalid");
    const link = await createLink(episode, GAD7);
    expect(await errorOf(submit(link.token, [0, 0, 0]))).toBe("every item must be answered");
    expect(await errorOf(submit(link.token, [0, 0, 0, 0, 0, 0, 9]))).toBe("answer out of range");
    expect(await errorOf(submit(link.token, "nonsense"))).toBe("every item must be answered");
    expect((await open(link.token)).short_name).toBe("GAD-7");
  });

  it("stops working when the episode closes", async () => {
    const { episode } = await newEpisode("ClosesLater");
    const link = await createLink(episode);
    await call(w.users.clin1, "select kashcare.close_episode($1, $2)", [episode, "Fictional discharge summary."]);
    expect(await errorOf(open(link.token))).toBe("link_unavailable");
    expect(await errorOf(submit(link.token, Array(9).fill(0)))).toBe("link_unavailable");
  });

  it("stops working when it expires", async () => {
    const { client, episode } = await newEpisode("Expired");
    const token = "b".repeat(64);
    await w.db.query(
      `insert into kashcare.assessment_links (tenant_id, client_id, episode_id, assessment_id, token_hash, created_by, created_at, expires_at)
       values ($1, $2, $3, $4, $5, $6, now() - interval '8 days', now() - interval '1 day')`,
      [w.tenants.A, client, episode, PHQ9, sha256(token), w.users.clin1.id]
    );
    expect(await errorOf(open(token))).toBe("link_unavailable");
    expect((await linksOf(client))[0].status).toBe("expired");
  });
});

describe("cancelling a link", () => {
  it("lets an assigned clinician cancel a waiting link, once", async () => {
    const { client, episode } = await newEpisode("Cancel");
    const link = await createLink(episode);
    expect((await linksOf(client))[0].status).toBe("waiting");
    expect(await errorOf(call(w.users.clin2, "select kashcare.revoke_assessment_link($1)", [link.id]))).toBe("not_found");
    await call(w.users.clin1, "select kashcare.revoke_assessment_link($1)", [link.id]);
    expect((await linksOf(client))[0].status).toBe("cancelled");
    expect(await errorOf(open(link.token))).toBe("link_unavailable");
    expect(await errorOf(call(w.users.clin1, "select kashcare.revoke_assessment_link($1)", [link.id]))).toBe("link_not_waiting");
  });

  it("can't undo a completed link", async () => {
    const { episode } = await newEpisode("Done");
    const link = await createLink(episode, GAD7);
    await submit(link.token, Array(7).fill(0));
    expect(await errorOf(call(w.users.clin1, "select kashcare.revoke_assessment_link($1)", [link.id]))).toBe("link_not_waiting");
    expect(await errorOf(w.db.query("update kashcare.assessment_links set completed_at = now() where id = $1", [link.id]))).toBe("assessment_link_immutable");
  });

  it("hides a client's links from other practices and from clinicians outside the care team", async () => {
    const { client, episode } = await newEpisode("Private");
    await createLink(episode);
    expect(await errorOf(linksOf(client, w.users.clin2))).toBe("not_found");
    expect(await errorOf(linksOf(client, w.users.ownerB))).toBe("not_found");
    expect(await linksOf(client, w.users.desk)).toEqual([]);
  });
});

describe("printing a report", () => {
  it("records an export for clinicians who can see the client, and nobody else", async () => {
    const { client } = await newEpisode("Report");
    await call(w.users.clin1, "select kashcare.log_assessment_report($1, $2)", [w.tenants.A, client]);
    const { rows } = await w.db.query("select 1 from kashcare.audit_events where entity_id = $1 and action = 'export' and reason = 'assessment report'", [client]);
    expect(rows).toHaveLength(1);
    for (const user of [w.users.desk, w.users.clin2, w.users.ownerB]) {
      expect(await errorOf(call(user, "select kashcare.log_assessment_report($1, $2)", [w.tenants.A, client]))).toBe("not_found");
    }
  });
});
