import { assessmentResultSchema, meResponseSchema } from "@kashcare/shared";
import { describe, expect, it, vi } from "vitest";

import { ApiRequestError, createApiClient } from "@/lib/api";
import { ME, RESULTS } from "./fakes";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("API client", () => {
  it("sends the access token and query, and validates the response", async () => {
    const fetchImpl = vi.fn(async () => json(200, ME));
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    const result = await api.get("v1/me", meResponseSchema, { query: { search: "x", status: undefined } });
    expect(result).toEqual(ME);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("http://api.test/v1/me?search=x");
    expect(init.headers).toMatchObject({ Authorization: "Bearer a.b.c" });
    expect(init.credentials).toBe("omit");
  });

  it("doesn't call the API without a session", async () => {
    const fetchImpl = vi.fn();
    const api = createApiClient("http://api.test", async () => null, fetchImpl as unknown as typeof fetch);
    await expect(api.get("v1/me", meResponseSchema)).rejects.toMatchObject({ status: 401, code: "not_authenticated" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes the API's error code and message through", async () => {
    const fetchImpl = vi.fn(async () => json(404, { error: { code: "practice_not_found", message: "That practice wasn't found." } }));
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    await expect(api.get("v1/me", meResponseSchema)).rejects.toEqual(new ApiRequestError(404, "practice_not_found", "That practice wasn't found."));
  });

  it("refuses responses that don't match the contract", async () => {
    const fetchImpl = vi.fn(async () => json(200, { user: { id: "nope" } }));
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    await expect(api.get("v1/me", meResponseSchema)).rejects.toMatchObject({ code: "unexpected_response" });
  });

  it("turns network failures into a readable error", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    await expect(api.get("v1/me", meResponseSchema)).rejects.toMatchObject({ status: 0, code: "network_error" });
  });

  it("posts JSON and validates the response", async () => {
    const fetchImpl = vi.fn(async () => json(201, RESULTS.results[0]));
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    const result = await api.post("v1/x", { answers: [1, 2] }, assessmentResultSchema);
    expect(result).toEqual(RESULTS.results[0]);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ answers: [1, 2] }));
    expect(init.headers).toMatchObject({ Authorization: "Bearer a.b.c", "Content-Type": "application/json" });
    expect(init.credentials).toBe("omit");
  });

  it("accepts an empty 204 response when no body is expected", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const api = createApiClient("http://api.test", async () => "a.b.c", fetchImpl as unknown as typeof fetch);
    await expect(api.post("v1/x/remove", { reason: "Fictional" })).resolves.toBeUndefined();
  });

  it("sends public requests without the session's token, even when signed in", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const getToken = vi.fn(async () => "a.b.c");
    const api = createApiClient("http://api.test", getToken, fetchImpl as unknown as typeof fetch);
    await expect(api.postPublic("v1/public/x", { token: "t" })).resolves.toBeUndefined();
    const [, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.headers).not.toHaveProperty("Authorization");
    expect(init.credentials).toBe("omit");
    expect(getToken).not.toHaveBeenCalled();
  });
});
