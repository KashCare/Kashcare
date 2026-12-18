import type { Page } from "@playwright/test";

export const SUPABASE = "https://e2e-fictional.supabase.co";
export const API = "https://api.e2e-fictional.test";
export const VALID_CODE = "123456";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USER_ID = "8d6f3c1e-2b7a-4c39-9a51-0f4e2d7b6a10";
const now = () => Math.floor(Date.now() / 1000);

export const CLINIC = {
  practiceId: "1c2b3a4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  practiceName: "Fictional Valley Clinic",
  practiceType: "clinic",
  isDemo: false,
  roles: ["clinician"],
};
export const CAMPUS = {
  practiceId: "2d3c4b5a-6f7e-4b8c-9d0e-1f2a3b4c5d6e",
  practiceName: "Fictional Campus Wellbeing",
  practiceType: "campus",
  isDemo: true,
  roles: ["campus_coordinator"],
};

const CLIENTS = [
  { id: "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f", code: "KC-0001", name: "Fictional Meera", status: "active", clinicianId: null, clinicianName: "Dr Fictional Rao", nextSessionAt: "2026-12-18T05:30:00Z", lastSessionAt: "2026-12-11T05:30:00Z", therapyConsent: "granted" },
  { id: "4f5e6d7c-8b9a-4d0e-9f2a-3b4c5d6e7f80", code: "KC-0002", name: "Fictional Kabir", status: "active", clinicianId: null, clinicianName: null, nextSessionAt: null, lastSessionAt: null, therapyConsent: "pending" },
];

// Assessment scales as the API returns them. Item wording here is placeholder
// text: the real wording lives in the database migrations.
const PHQ9_ID = "00000000-0000-4000-8000-000000000009";
const RSES_ID = "00000000-0000-4000-8000-000000000010";
const EPISODE_ID = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const frequency = ["Not at all", "Several days", "More than half the days", "Nearly every day"].map((label, value) => ({ value, label }));
const SCALES = [
  {
    id: PHQ9_ID, code: "phq9", name: "Patient Health Questionnaire-9", shortName: "PHQ-9", measures: "Depression symptoms",
    description: null, version: 1, itemCount: 9, minScore: 0, maxScore: 27, hasBands: true, builtIn: true,
    sourceCitation: "Kroenke K, Spitzer RL, Williams JBW. 2001.", sourceUrl: "https://www.phqscreeners.com/",
    licenceNote: "Needs legal review.", licenceReviewed: false,
    stem: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
    items: Array.from({ length: 9 }, (_, i) => ({ id: `q${i + 1}`, text: `Placeholder PHQ-9 item ${i + 1}` })),
    options: frequency, reverseItems: [],
    bands: [
      { min: 0, max: 4, label: "Minimal" }, { min: 5, max: 9, label: "Mild" }, { min: 10, max: 14, label: "Moderate" },
      { min: 15, max: 19, label: "Moderately severe" }, { min: 20, max: 27, label: "Severe" },
    ],
    flagItems: [{ item: 9, atLeast: 1 }],
  },
  {
    id: RSES_ID, code: "rses", name: "Rosenberg Self-Esteem Scale", shortName: "Rosenberg", measures: "Self-esteem",
    description: null, version: 1, itemCount: 10, minScore: 0, maxScore: 30, hasBands: false, builtIn: true,
    sourceCitation: "Rosenberg M. 1965.", sourceUrl: "https://socy.umd.edu/about-us/using-rosenberg-self-esteem-scale",
    licenceNote: "Needs legal review.", licenceReviewed: false,
    stem: "Below is a list of statements dealing with your general feelings about yourself.",
    items: Array.from({ length: 10 }, (_, i) => ({ id: `q${i + 1}`, text: `Placeholder Rosenberg item ${i + 1}` })),
    options: ["Strongly agree", "Agree", "Disagree", "Strongly disagree"].map((label, i) => ({ value: 3 - i, label })),
    reverseItems: [3, 5, 8, 9, 10], bands: [], flagItems: [],
  },
];
const DETAIL_ONLY = ["stem", "items", "options", "reverseItems", "bands", "flagItems"];
const summaryOf = (scale: (typeof SCALES)[number]) => Object.fromEntries(Object.entries(scale).filter(([key]) => !DETAIL_ONLY.includes(key)));

type Factor = { id: string; factor_type: "totp"; status: "verified" | "unverified"; friendly_name: string; created_at: string; updated_at: string };
type Options = { password?: string; memberships?: object[]; verifiedFactor?: boolean };

/**
 * A small stand-in for Supabase Auth and the KashCare API, at the network
 * layer. Everything else leaving the page is blocked.
 */
export async function mockServices(page: Page, options: Options = {}) {
  const password = options.password ?? "a-fictional-password";
  const memberships = options.memberships ?? [CLINIC, CAMPUS];
  const factors: Factor[] = options.verifiedFactor
    ? [{ id: "factor-1", factor_type: "totp", status: "verified", friendly_name: "Authenticator app", created_at: "2026-12-01T05:00:00Z", updated_at: "2026-12-01T05:00:00Z" }]
    : [];
  let aal: "aal1" | "aal2" = "aal1";
  const seen = { publicAuthHeaders: [] as string[], apiAuthHeaders: [] as string[], external: [] as string[], clientQueries: [] as string[], posts: [] as { path: string; body: unknown }[] };
  // Results recorded in this browser session. The real API scores in the database; this mock mirrors those rules.
  const results: object[] = [];
  // Links made in this browser session, with their secret (the real API keeps only a hash).
  type Link = { id: string; token: string; assessmentId: string; shortName: string; episodeId: string; status: string; createdAt: string; expiresAt: string; completedAt: string | null; createdByName: string; resultId: string | null };
  const links: Link[] = [];
  // Billing in this browser session. The real database calculates totals; this mirrors it without GST.
  const SESSION_ID = "6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f";
  let billed = false;
  type Invoice = { id: string; clientId: string; number: string | null; status: string; issuedOn: string | null; dueOn: string | null; lines: { id: string; sessionId: string | null; description: string; amountPaise: number; waived: boolean }[]; payments: Payment[]; paymentLink: { id: string; token: string; createdAt: string; expiresAt: string } | null };
  type Refund = { id: string; amountPaise: number; method: string; status: string; reason: string; refundedAt: string | null; createdAt: string; createdByName: string | null };
  type Payment = { id: string; amountPaise: number; method: string; reference: string | null; receivedAt: string; recordedByName: string | null; reversedAt: null; reverseReason: null; online: boolean; refunds: Refund[] };
  // Online checkouts started in this browser session: order id → invoice and amount.
  const orders = new Map<string, { invoice: Invoice; amountPaise: number; method: string }>();
  const invoices: Invoice[] = [];
  // The resource library: what the practice keeps, the files' bytes, and links shared with clients.
  type Resource = {
    id: string; kind: "file" | "link"; title: string; description: string | null; url: string | null; fileName: string | null;
    mimeType: string | null; sizeBytes: number | null; rights: string; source: string | null; createdAt: string; updatedAt: string;
    createdByName: string | null; archivedAt: string | null; fileRemovedAt: string | null; canEdit: boolean; activeShares: number;
  };
  const resources: Resource[] = [];
  const files = new Map<string, Buffer>();
  type Share = { id: string; resourceId: string; clientId: string; token: string; status: "active" | "cancelled"; createdAt: string; expiresAt: string; openCount: number; lastOpenedAt: string | null };
  const shares: Share[] = [];
  // Messages: what each client agreed to, the messages "sent" (the real API uses a mock sender too), and reminder timing.
  type Preferences = { whatsapp: boolean; email: boolean; howAgreed: string | null; recordedAt: string | null; recordedByName: string | null };
  const preferences = new Map<string, Preferences>();
  const messages: { clientId: string; id: string; channel: string; kind: string; toHint: string; body: string; status: string; error: null; createdAt: string; sentAt: string; createdByName: string }[] = [];
  let reminders = "off";
  const withoutOwner = (message: (typeof messages)[number]) => Object.fromEntries(Object.entries(message).filter(([key]) => key !== "clientId"));
  const totalOf = (inv: Invoice) => inv.lines.reduce((sum, l) => sum + (l.waived ? 0 : l.amountPaise), 0);
  const paidOf = (inv: Invoice) =>
    inv.payments.reduce((sum, p) => sum + p.amountPaise - p.refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amountPaise, 0), 0);
  const statusOf = (inv: Invoice) => (paidOf(inv) >= totalOf(inv) ? "paid" : paidOf(inv) > 0 ? "partially_paid" : "issued");
  const detailOf = (inv: Invoice) => {
    const client = CLIENTS.find((c) => c.id === inv.clientId)!;
    return {
      id: inv.id, number: inv.number, status: inv.status, clientId: client.id, billToName: client.name, billToCode: client.code,
      issuedOn: inv.issuedOn, dueOn: inv.dueOn, subtotalPaise: totalOf(inv), cgstPaise: 0, sgstPaise: 0, igstPaise: 0,
      totalPaise: totalOf(inv), paidPaise: paidOf(inv), gstRateBp: 0, placeOfSupply: null, sacCode: null, notes: null,
      sellerName: "Fictional Valley Clinic LLP", sellerAddress: "1 Fictional Road, Bengaluru", sellerGstin: null, sellerStateCode: "29",
      voidedAt: null, voidReason: null, replacesInvoiceId: null, replacesNumber: null, replacedById: null,
      lines: inv.lines, payments: inv.payments,
      paymentLink: inv.paymentLink && { id: inv.paymentLink.id, createdAt: inv.paymentLink.createdAt, expiresAt: inv.paymentLink.expiresAt },
    };
  };
  const score = (body: { episodeId: string; assessmentId: string; answers: number[] }, viaLink: boolean) => {
    const used = SCALES.find((s) => s.id === body.assessmentId)!;
    const total = body.answers.reduce((sum, value, i) => sum + ((used.reverseItems as number[]).includes(i + 1) ? 3 - value : value), 0);
    return {
      id: `9f0a1b2c-3d4e-4f5a-8b6c-${String(results.length + 1).padStart(12, "0")}`,
      assessmentId: used.id, code: used.code, name: used.name, shortName: used.shortName,
      totalScore: total, minScore: used.minScore, maxScore: used.maxScore,
      severityBand: used.bands.find((b) => total >= b.min && total <= b.max)?.label ?? null,
      answers: body.answers,
      flaggedItems: used.flagItems.filter((f) => body.answers[f.item - 1] >= f.atLeast).map((f) => f.item),
      administeredAt: new Date().toISOString(), administeredById: USER_ID, administeredByName: "Dr Fictional Rao",
      episodeId: body.episodeId, sessionId: null, viaLink,
    };
  };

  const user = (email = "asha.fictional@example.test") => ({
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: {},
    user_metadata: {},
    factors: factors.length ? factors : undefined,
    created_at: "2026-12-01T05:00:00Z",
  });
  const session = () => ({
    access_token: `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub: USER_ID, role: "authenticated", aud: "authenticated", aal, exp: now() + 3600 })}.e2e`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now() + 3600,
    refresh_token: `e2e-refresh-${aal}`,
    user: user(),
  });
  const tokenAal = (header: string | undefined) => {
    try {
      return JSON.parse(Buffer.from((header ?? "").split(" ")[1].split(".")[1], "base64url").toString()).aal as string;
    } catch {
      return "aal1";
    }
  };

  await page.route(
    (url) => url.hostname !== "localhost",
    async (route) => {
      seen.external.push(new URL(route.request().url()).origin);
      await route.abort("blockedbyclient");
    }
  );

  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/auth/v1", "");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: cors, json: body });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

    if (path === "/token" && url.searchParams.get("grant_type") === "password") {
      const body = request.postDataJSON() as { email: string; password: string };
      if (body.password !== password) return json(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
      aal = "aal1";
      return json(200, session());
    }
    if (path === "/token" && url.searchParams.get("grant_type") === "refresh_token") return json(200, session());
    if (path === "/user") return json(200, user());
    if (path === "/logout") return route.fulfill({ status: 204, headers: cors });
    if (path === "/factors" && request.method() === "POST") {
      factors.push({ id: "factor-new", factor_type: "totp", status: "unverified", friendly_name: "Authenticator app", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      return json(200, {
        id: "factor-new",
        type: "totp",
        friendly_name: "Authenticator app",
        // Raw SVG, as the Auth server sends it; auth-js adds an unencoded data: prefix.
        totp: { qr_code: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"160\" height=\"160\" viewBox=\"0 0 4 4\"><rect width=\"4\" height=\"4\" fill=\"#fff\"/><rect x=\"1\" y=\"1\" width=\"2\" height=\"2\" fill=\"#000\"/></svg>", secret: "FICTIONALSECRET234", uri: "otpauth://totp/KashCare" },
      });
    }
    const factor = /^\/factors\/([^/]+)(\/challenge|\/verify)?$/.exec(path);
    if (factor) {
      const [, id, action] = factor;
      if (!action && request.method() === "DELETE") {
        factors.splice(factors.findIndex((f) => f.id === id), 1);
        return json(200, { id });
      }
      if (action === "/challenge") return json(200, { id: "challenge-1", type: "totp", expires_at: now() + 300 });
      if (action === "/verify") {
        const body = request.postDataJSON() as { code: string };
        if (body.code !== VALID_CODE) return json(422, { error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" });
        const target = factors.find((f) => f.id === id);
        if (target) target.status = "verified";
        aal = "aal2";
        return json(200, session());
      }
    }
    return json(404, { error_code: "not_found", msg: "Not mocked" });
  });

  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      "Access-Control-Allow-Origin": "http://localhost:5181",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Expose-Headers": "X-Request-Id",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const auth = request.headers()["authorization"];
    const reply = (json: unknown, status = 200) => route.fulfill({ status, headers: cors, json });
    if (url.pathname.startsWith("/v1/public/payment-links/") || url.pathname === "/v1/public/mock-gateway/pay") {
      seen.publicAuthHeaders.push(auth ?? "");
      const body = request.postDataJSON() as { token?: string; method?: string; orderId?: string; outcome?: string };
      if (url.pathname === "/v1/public/mock-gateway/pay") {
        const order = orders.get(body.orderId ?? "");
        if (!order) return reply({ error: { code: "order_not_found", message: "That payment wasn't started here." } }, 404);
        orders.delete(body.orderId ?? "");
        if (body.outcome !== "success") return reply({ status: "failed" });
        // What the gateway's signed callback does in the real API.
        order.invoice.payments.push({ id: `e1f2a3b4-c5d6-4e7f-8a9b-${String(order.invoice.payments.length + 1).padStart(12, "0")}`, amountPaise: order.amountPaise, method: order.method, reference: "pay_e2efictional01", receivedAt: new Date().toISOString(), recordedByName: null, reversedAt: null, reverseReason: null, online: true, refunds: [] });
        order.invoice.status = statusOf(order.invoice);
        return reply({ status: "captured" });
      }
      const owner = invoices.find((inv) => inv.paymentLink?.token === body.token);
      if (!owner) return reply({ error: { code: "link_unavailable", message: "This link can't be used." } }, 404);
      const d = detailOf(owner);
      const balance = Math.max(d.totalPaise - d.paidPaise, 0);
      if (url.pathname.endsWith("/open")) {
        return reply({ practiceName: CLINIC.practiceName, sellerName: d.sellerName, sellerAddress: d.sellerAddress, sellerGstin: null, number: d.number, issuedOn: d.issuedOn, dueOn: d.dueOn,
          lines: d.lines.map((l) => ({ description: l.description, amountPaise: l.amountPaise, waived: l.waived })), subtotalPaise: d.subtotalPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0,
          totalPaise: d.totalPaise, paidPaise: d.paidPaise, balancePaise: balance, expiresAt: owner.paymentLink!.expiresAt, onlinePayments: true });
      }
      const orderId = `order_${String(orders.size + 1).padStart(24, "0")}`;
      orders.set(orderId, { invoice: owner, amountPaise: balance, method: body.method ?? "upi" });
      return reply({ orderId, amountPaise: balance, gateway: "mock" });
    }
    if (url.pathname.startsWith("/v1/public/resource-links/")) {
      seen.publicAuthHeaders.push(auth ?? "");
      const body = request.postDataJSON() as { token?: string };
      const share = shares.find((x) => x.token === body.token && x.status === "active");
      const item = share && resources.find((r) => r.id === share.resourceId && !r.archivedAt && r.rights !== "practitioner_only");
      if (!share || !item) return reply({ error: { code: "link_unavailable", message: "This link can't be used." } }, 404);
      if (url.pathname.endsWith("/open")) {
        share.openCount += 1;
        share.lastOpenedAt = new Date().toISOString();
        return reply({ practiceName: CLINIC.practiceName, title: item.title, description: item.description, kind: item.kind, url: item.url, fileName: item.fileName, mimeType: item.mimeType, sizeBytes: item.sizeBytes, source: item.source, expiresAt: share.expiresAt });
      }
      return route.fulfill({ status: 200, headers: { ...cors, "Content-Type": item.mimeType!, "Content-Disposition": `attachment; filename="${item.fileName}"` }, body: files.get(item.id)! });
    }
    if (url.pathname.startsWith("/v1/public/assessment-links/")) {
      seen.publicAuthHeaders.push(auth ?? "");
      const body = request.postDataJSON() as { token: string; answers?: number[] };
      const link = links.find((l) => l.token === body.token && l.status === "waiting");
      if (!link) return reply({ error: { code: "link_unavailable", message: "This link can't be used." } }, 404);
      const used = SCALES.find((s) => s.id === link.assessmentId)!;
      if (url.pathname.endsWith("/open")) {
        return reply({ practiceName: CLINIC.practiceName, shortName: used.shortName, name: used.name, stem: used.stem, items: used.items, options: used.options, expiresAt: link.expiresAt });
      }
      const result = score({ episodeId: link.episodeId, assessmentId: link.assessmentId, answers: body.answers ?? [] }, true);
      results.unshift(result);
      Object.assign(link, { status: "completed", completedAt: result.administeredAt, resultId: result.id });
      return route.fulfill({ status: 204, headers: cors });
    }
    seen.apiAuthHeaders.push(auth ?? "");
    const mfaRequired = tokenAal(auth) !== "aal2" && factors.some((f) => f.status === "verified");
    if (url.pathname === "/v1/me") {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: { user: { id: USER_ID, email: "asha.fictional@example.test", aal: tokenAal(auth) }, mfaRequired, memberships: mfaRequired ? [] : memberships },
      });
    }
    if (/^\/v1\/practices\/[^/]+\/clients$/.test(url.pathname)) {
      seen.clientQueries.push(url.search);
      const q = (url.searchParams.get("search") ?? "").toLowerCase();
      return route.fulfill({ status: 200, headers: cors, json: { clients: CLIENTS.filter((c) => c.name.toLowerCase().includes(q)) } });
    }
    const ok = (json: unknown, status = 200) => route.fulfill({ status, headers: cors, json });
    const practice = /^\/v1\/practices\/[^/]+/.exec(url.pathname)?.[0];
    const rest = practice ? url.pathname.slice(practice.length) : "";
    if (rest.startsWith("/resources")) {
      const active = (id: string) => shares.filter((x) => x.resourceId === id && x.status === "active").length;
      const list = () => resources.map((r) => ({ ...r, activeShares: active(r.id) }));
      if (rest === "/resources" && request.method() === "GET") {
        const used = resources.filter((r) => r.kind === "file" && !r.fileRemovedAt).reduce((sum, r) => sum + (r.sizeBytes ?? 0), 0);
        return ok({ resources: list(), allowance: { usedBytes: used, limitBytes: 104_857_600 } });
      }
      const add = (fields: Partial<Resource>) => {
        const at = new Date().toISOString();
        const id = `d1e2f3a4-b5c6-4d7e-8f9a-${String(resources.length + 1).padStart(12, "0")}`;
        resources.unshift({ id, kind: "link", title: "", description: null, url: null, fileName: null, mimeType: null, sizeBytes: null, rights: "own_work", source: null, createdAt: at, updatedAt: at, createdByName: "Dr Fictional Rao", archivedAt: null, fileRemovedAt: null, canEdit: true, activeShares: 0, ...fields });
        return id;
      };
      if (rest === "/resources" && request.method() === "POST") {
        const body = request.postDataJSON() as { title: string; rights: string; url: string; description?: string; source?: string };
        seen.posts.push({ path: rest, body });
        return ok({ id: add({ kind: "link", title: body.title, rights: body.rights, url: body.url, description: body.description ?? null, source: body.source ?? null }) }, 201);
      }
      if (rest === "/resources/files" && request.method() === "POST") {
        // A small multipart reader: text fields, and the one file part's bytes.
        const raw = request.postDataBuffer()!;
        const boundary = /boundary=(.+)$/.exec(request.headers()["content-type"] ?? "")![1];
        const fields: Record<string, string> = {};
        let file: { name: string; bytes: Buffer } | null = null;
        for (const part of raw.toString("latin1").split(`--${boundary}`).slice(1, -1)) {
          const split = part.indexOf("\r\n\r\n");
          const head = part.slice(0, split);
          const content = part.slice(split + 4, -2);
          const name = /name="([^"]+)"/.exec(head)![1];
          const fileName = /filename="([^"]*)"/.exec(head)?.[1];
          if (fileName !== undefined) file = { name: Buffer.from(fileName, "latin1").toString("utf8"), bytes: Buffer.from(content, "latin1") };
          else fields[name] = Buffer.from(content, "latin1").toString("utf8");
        }
        seen.posts.push({ path: rest, body: { ...fields, fileName: file?.name, size: file?.bytes.length } });
        if (!file || !file.bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) return ok({ error: { code: "resource_file_type", message: "Only PDF, PNG and JPEG files can be added." } }, 422);
        const id = add({ kind: "file", title: fields.title, rights: fields.rights, description: fields.description ?? null, source: fields.source ?? null, fileName: file.name, mimeType: "application/pdf", sizeBytes: file.bytes.length });
        files.set(id, file.bytes);
        return ok({ id }, 201);
      }
      const one = /^\/resources\/([^/]+)(?:\/(file|archive|restore|remove-file))?$/.exec(rest);
      const item = one && resources.find((r) => r.id === one[1]);
      if (!item) return ok({ error: { code: "resource_not_found", message: "That resource wasn't found." } }, 404);
      if (one![2] === "file") {
        return route.fulfill({ status: 200, headers: { ...cors, "Content-Type": item.mimeType!, "Content-Disposition": `attachment; filename="${item.fileName}"` }, body: files.get(item.id)! });
      }
      if (one![2] === "archive") {
        item.archivedAt = new Date().toISOString();
        shares.filter((x) => x.resourceId === item.id).forEach((x) => (x.status = "cancelled"));
        return route.fulfill({ status: 204, headers: cors });
      }
      if (one![2] === "restore") {
        item.archivedAt = null;
        return route.fulfill({ status: 204, headers: cors });
      }
      const body = request.postDataJSON() as Partial<Resource>;
      Object.assign(item, { title: body.title, rights: body.rights, description: body.description ?? null, source: body.source ?? null, ...(item.kind === "link" ? { url: body.url } : {}) });
      return ok({ ...item, activeShares: active(item.id) });
    }
    const sharesMatch = /^\/clients\/([^/]+)\/resource-shares(?:\/([^/]+)\/cancel)?$/.exec(rest);
    if (sharesMatch) {
      const mine = () =>
        shares.filter((x) => x.clientId === sharesMatch[1]).map((x) => {
          const item = resources.find((r) => r.id === x.resourceId)!;
          return { id: x.id, resourceId: x.resourceId, title: item.title, kind: item.kind, status: x.status, createdAt: x.createdAt, expiresAt: x.expiresAt, createdByName: "Dr Fictional Rao", openCount: x.openCount, lastOpenedAt: x.lastOpenedAt };
        });
      if (sharesMatch[2]) {
        const share = shares.find((x) => x.id === sharesMatch[2]);
        if (share) share.status = "cancelled";
        return route.fulfill({ status: 204, headers: cors });
      }
      if (request.method() === "GET") return ok({ shares: mine() });
      const body = request.postDataJSON() as { resourceId: string; validDays: number };
      seen.posts.push({ path: rest, body });
      const token = Array.from({ length: 64 }, (_, i) => "0123456789abcdef"[(i * 7 + shares.length * 3 + 5) % 16]).join("");
      const share: Share = {
        id: `e2f3a4b5-c6d7-4e8f-9a0b-${String(shares.length + 1).padStart(12, "0")}`, resourceId: body.resourceId, clientId: sharesMatch[1], token, status: "active",
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + body.validDays * 86_400_000).toISOString(), openCount: 0, lastOpenedAt: null,
      };
      shares.unshift(share);
      return ok({ id: share.id, token, expiresAt: share.expiresAt }, 201);
    }
    if (rest === "/reminder-settings") {
      if (request.method() === "PUT") {
        reminders = (request.postDataJSON() as { reminders: string }).reminders;
        seen.posts.push({ path: rest, body: { reminders } });
        return route.fulfill({ status: 204, headers: cors });
      }
      return ok({ reminders, messaging: "mock" });
    }
    const prefMatch = /^\/clients\/([^/]+)\/contact-preferences$/.exec(rest);
    if (prefMatch) {
      const hints = { phoneHint: "••3210", emailHint: "f•••@example.test" };
      if (request.method() === "PUT") {
        const body = request.postDataJSON() as { whatsapp: boolean; email: boolean; howAgreed: string | null };
        seen.posts.push({ path: rest, body });
        preferences.set(prefMatch[1], { ...body, recordedAt: new Date().toISOString(), recordedByName: "Dr Fictional Rao" });
      }
      return ok({ ...(preferences.get(prefMatch[1]) ?? { whatsapp: false, email: false, howAgreed: null, recordedAt: null, recordedByName: null }), ...hints });
    }
    const messagesMatch = /^\/clients\/([^/]+)\/messages$/.exec(rest);
    if (messagesMatch) {
      const clientId = messagesMatch[1];
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { kind: string; token: string; channel: "whatsapp" | "email" };
        seen.posts.push({ path: rest, body });
        if (!preferences.get(clientId)?.[body.channel]) {
          return ok({ error: { code: "contact_not_allowed", message: "The client hasn't agreed to messages this way. Record their agreement on their page first." } }, 422);
        }
        const at = new Date().toISOString();
        const message = {
          clientId, id: `a9b8c7d6-e5f4-4a3b-8c2d-${String(messages.length + 1).padStart(12, "0")}`, channel: body.channel, kind: body.kind,
          toHint: body.channel === "whatsapp" ? "••3210" : "f•••@example.test",
          body: "Fictional Valley Clinic has sent you a short questionnaire to fill in: [link] It works once, until 24 Dec 2026.",
          status: "sent", error: null, createdAt: at, sentAt: at, createdByName: "Dr Fictional Rao",
        };
        messages.unshift(message);
        return ok(withoutOwner(message), 201);
      }
      return ok({ messages: messages.filter((m) => m.clientId === clientId).map(withoutOwner) });
    }
    if (rest === "/assessments") return ok({ assessments: SCALES.map(summaryOf) });
    const scale = SCALES.find((s) => rest === `/assessments/${s.id}`);
    if (scale) return ok(scale);
    if (rest === "/billing-settings") {
      return ok({ practiceName: CLINIC.practiceName, legalName: "Fictional Valley Clinic LLP", billingAddress: "1 Fictional Road, Bengaluru", gstin: null, stateCode: "29", sacCode: null, gstEnabled: false, invoiceDueDays: 7, defaultFeePaise: 150000 });
    }
    if (/^\/clients\/[^/]+\/unbilled-sessions$/.test(rest)) {
      return ok({ sessions: billed ? [] : [{ sessionId: SESSION_ID, startsAt: "2026-12-10T05:30:00Z", kind: "individual", status: "completed", clinicianName: "Dr Fictional Rao", feePaise: 200000, description: "Individual session, 10 Dec 2026" }] });
    }
    if (rest === "/invoices" && request.method() === "GET") {
      const clientId = url.searchParams.get("clientId");
      return ok({
        invoices: invoices.filter((inv) => inv.status !== "void" && (!clientId || inv.clientId === clientId)).map((inv) => {
          const d = detailOf(inv);
          return { id: d.id, number: d.number, status: d.status, clientId: d.clientId, clientName: d.billToName, clientCode: d.billToCode, issuedOn: d.issuedOn, dueOn: d.dueOn, totalPaise: d.totalPaise, paidPaise: d.paidPaise, overdue: false };
        }),
      });
    }
    if (rest === "/invoices" && request.method() === "POST") {
      const body = request.postDataJSON() as { clientId: string; lines: { sessionId?: string | null; description: string; amountPaise: number; waived?: boolean }[] };
      seen.posts.push({ path: rest, body });
      const id = `b1c2d3e4-f5a6-4b7c-8d9e-${String(invoices.length + 1).padStart(12, "0")}`;
      invoices.push({ id, clientId: body.clientId, number: null, status: "draft", issuedOn: null, dueOn: null, payments: [], paymentLink: null,
        lines: body.lines.map((l, i) => ({ id: `c1d2e3f4-a5b6-4c7d-8e9f-${String(i + 1).padStart(12, "0")}`, sessionId: l.sessionId ?? null, description: l.description, amountPaise: l.amountPaise, waived: l.waived ?? false })) });
      billed = body.lines.some((l) => l.sessionId === SESSION_ID);
      return ok({ id }, 201);
    }
    const linkMatch = /^\/invoices\/([^/]+)\/payment-link$/.exec(rest);
    const linked = linkMatch && invoices.find((inv) => inv.id === linkMatch[1]);
    if (linked) {
      const token = Array.from({ length: 64 }, (_, i) => "0123456789abcdef"[(i * 5 + 3) % 16]).join("");
      linked.paymentLink = { id: "f1a2b3c4-d5e6-4f7a-8b9c-000000000001", token, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
      seen.posts.push({ path: rest, body: {} });
      return ok({ id: linked.paymentLink.id, token, expiresAt: linked.paymentLink.expiresAt }, 201);
    }
    const refundMatch = /^\/invoices\/([^/]+)\/payments\/([^/]+)\/refunds$/.exec(rest);
    const refunded = refundMatch && invoices.find((inv) => inv.id === refundMatch[1]);
    const refundedPayment = refunded && refunded.payments.find((p) => p.id === refundMatch[2]);
    if (refunded && refundedPayment) {
      const body = request.postDataJSON() as { amountPaise: number; reason: string; method: string | null };
      seen.posts.push({ path: rest, body });
      const id = `a2b3c4d5-e6f7-4a8b-9c0d-${String(refundedPayment.refunds.length + 1).padStart(12, "0")}`;
      const at = new Date().toISOString();
      refundedPayment.refunds.push({ id, amountPaise: body.amountPaise, method: body.method ?? refundedPayment.method, status: "succeeded", reason: body.reason, refundedAt: at, createdAt: at, createdByName: "Fictional Desk" });
      refunded.status = statusOf(refunded);
      return ok({ id, status: "succeeded" }, 201);
    }
    if (rest === "/billing-reports/collections") {
      const rows = invoices.flatMap((inv) =>
        inv.payments.flatMap((p) => [
          { day: p.receivedAt.slice(0, 10), method: p.method, receivedPaise: p.amountPaise, payments: 1, refundedPaise: 0, refunds: 0 },
          ...p.refunds.map((r) => ({ day: (r.refundedAt ?? r.createdAt).slice(0, 10), method: r.method, receivedPaise: 0, payments: 0, refundedPaise: r.amountPaise, refunds: 1 })),
        ])
      );
      return ok({ from: url.searchParams.get("from"), to: url.searchParams.get("to"), rows });
    }
    if (rest === "/billing-reports/outstanding") {
      return ok({
        asOf: new Date().toISOString().slice(0, 10),
        invoices: invoices.filter((inv) => ["issued", "partially_paid"].includes(inv.status)).map((inv) => {
          const d = detailOf(inv);
          return { invoiceId: d.id, number: d.number, clientId: d.clientId, clientName: d.billToName, issuedOn: d.issuedOn, dueOn: d.dueOn, totalPaise: d.totalPaise, balancePaise: d.totalPaise - d.paidPaise, daysPastDue: 0, bucket: "current" };
        }),
      });
    }
    if (rest === "/billing-reports/gst-summary") return ok({ from: url.searchParams.get("from"), to: url.searchParams.get("to"), months: [] });
    const invoiceMatch = /^\/invoices\/([^/]+)(?:\/(issue|payments))?$/.exec(rest);
    const invoice = invoiceMatch && invoices.find((inv) => inv.id === invoiceMatch[1]);
    if (invoice && !invoiceMatch[2]) return ok(detailOf(invoice));
    if (invoice && invoiceMatch[2] === "issue") {
      const body = request.postDataJSON() as { issuedOn: string };
      seen.posts.push({ path: rest, body });
      Object.assign(invoice, { status: "issued", number: "INV/26-27/00001", issuedOn: body.issuedOn, dueOn: body.issuedOn });
      return ok({ number: invoice.number });
    }
    if (invoice && invoiceMatch[2] === "payments") {
      const body = request.postDataJSON() as { amountPaise: number; method: string; receivedOn: string; reference: string | null };
      seen.posts.push({ path: rest, body });
      invoice.payments.push({ id: `d1e2f3a4-b5c6-4d7e-8f9a-${String(invoice.payments.length + 1).padStart(12, "0")}`, amountPaise: body.amountPaise, method: body.method, reference: body.reference, receivedAt: `${body.receivedOn}T06:30:00Z`, recordedByName: "Fictional Desk", reversedAt: null, reverseReason: null, online: false, refunds: [] });
      invoice.status = statusOf(invoice);
      return ok({ id: invoice.payments.at(-1)!.id }, 201);
    }
    const linksMatch = /^\/clients\/([^/]+)\/(assessment-links|assessment-report)(?:\/([^/]+)\/cancel)?$/.exec(rest);
    if (linksMatch && CLIENTS.some((c) => c.id === linksMatch[1])) {
      const client = CLIENTS.find((c) => c.id === linksMatch[1])!;
      if (linksMatch[2] === "assessment-report") {
        return ok({
          practiceName: CLINIC.practiceName, generatedAt: new Date().toISOString(),
          client: { id: client.id, code: client.code, name: client.name, status: client.status, clinicianName: client.clinicianName },
          results,
        });
      }
      if (request.method() === "GET") return ok({ links: links.map((link) => Object.fromEntries(Object.entries(link).filter(([key]) => key !== "token"))) });
      seen.posts.push({ path: rest, body: request.postDataJSON() });
      if (linksMatch[3]) {
        const link = links.find((l) => l.id === linksMatch[3]);
        if (link) link.status = "cancelled";
        return route.fulfill({ status: 204, headers: cors });
      }
      const body = request.postDataJSON() as { episodeId: string; assessmentId: string };
      const used = SCALES.find((s) => s.id === body.assessmentId)!;
      const token = Array.from({ length: 64 }, (_, i) => "0123456789abcdef"[(i * 7 + links.length) % 16]).join("");
      const link: Link = {
        id: `a1b2c3d4-e5f6-4a7b-8c9d-${String(links.length + 1).padStart(12, "0")}`, token,
        assessmentId: used.id, shortName: used.shortName, episodeId: body.episodeId, status: "waiting",
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        completedAt: null, createdByName: "Dr Fictional Rao", resultId: null,
      };
      links.unshift(link);
      return ok({ id: link.id, token, expiresAt: link.expiresAt }, 201);
    }
    const clientMatch = /^\/clients\/([^/]+)(\/assessment-results)?(?:\/([^/]+)\/remove)?$/.exec(rest);
    const client = clientMatch && CLIENTS.find((c) => c.id === clientMatch[1]);
    if (client && !clientMatch[2]) {
      return ok({
        client: { id: client.id, code: client.code, name: client.name, status: client.status, clinicianName: client.clinicianName },
        episodes: [{ id: EPISODE_ID, status: "open", startDate: "2026-11-02", endDate: null, clinicianName: "Dr Fictional Rao", canOpen: true }],
      });
    }
    if (client && clientMatch[2] && clientMatch[3] && request.method() === "POST") {
      seen.posts.push({ path: rest, body: request.postDataJSON() });
      const index = results.findIndex((r) => (r as { id: string }).id === clientMatch[3]);
      if (index < 0) return ok({ error: { code: "result_not_found", message: "That result wasn't found." } }, 404);
      results.splice(index, 1);
      return route.fulfill({ status: 204, headers: cors });
    }
    if (client && clientMatch[2] && request.method() === "POST") {
      const body = request.postDataJSON() as { episodeId: string; assessmentId: string; answers: number[] };
      seen.posts.push({ path: rest, body });
      const result = score(body, false);
      results.unshift(result);
      return ok(result, 201);
    }
    if (client && clientMatch[2]) return ok({ results });
    return route.fulfill({ status: 404, headers: cors, json: { error: { code: "not_found", message: "Not found." } } });
  });

  return seen;
}
