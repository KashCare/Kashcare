import { apiErrorSchema } from "@kashcare/shared";
import type { z } from "zod";

/**
 * The only way the app reads or writes practice data: the KashCare API,
 * with the signed-in user's access token. The app never queries the
 * database directly.
 */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export type TokenSource = () => Promise<string | null>;

type GetOptions = { signal?: AbortSignal; query?: Record<string, string | undefined> };

export type ApiClient = {
  get<S extends z.ZodType>(path: string, schema: S, options?: GetOptions): Promise<z.infer<S>>;
  /** Sends JSON. With a schema the response body is validated and returned; without one, no body is expected. */
  post<S extends z.ZodType>(path: string, body: unknown, schema?: S): Promise<z.infer<S> | undefined>;
  /** Replaces a resource. Like post, validates the response when a schema is given. */
  put<S extends z.ZodType>(path: string, body: unknown, schema?: S): Promise<z.infer<S> | undefined>;
  /** For public endpoints (assessment links): sends no access token, even when someone is signed in. */
  postPublic<S extends z.ZodType>(path: string, body: unknown, schema?: S): Promise<z.infer<S> | undefined>;
};

const NETWORK = "Can't reach KashCare. Check your connection and try again.";
const UNEXPECTED = "KashCare sent an unexpected response. Try again.";

export function createApiClient(baseUrl: string, getToken: TokenSource, fetchImpl: typeof fetch = fetch): ApiClient {
  async function send(
    method: "GET" | "POST" | "PUT",
    path: string,
    init: { query?: GetOptions["query"]; body?: unknown; signal?: AbortSignal; anonymous?: boolean }
  ) {
    const token = init.anonymous ? null : await getToken();
    if (!token && !init.anonymous) throw new ApiRequestError(401, "not_authenticated", "Sign in to continue.");
    const url = new URL(path, `${baseUrl}/`);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined && value !== "") url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const hasBody = method !== "GET";
    if (hasBody) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: hasBody ? JSON.stringify(init.body ?? {}) : undefined,
        signal: init.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      if ((error as Error).name === "AbortError") throw error;
      throw new ApiRequestError(0, "network_error", NETWORK);
    }
    const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(body);
      if (parsed.success) throw new ApiRequestError(response.status, parsed.data.error.code, parsed.data.error.message);
      throw new ApiRequestError(response.status, "unexpected_response", UNEXPECTED);
    }
    return { status: response.status, body };
  }

  const validated = <S extends z.ZodType>(schema: S, status: number, body: unknown): z.infer<S> => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ApiRequestError(status, "unexpected_response", UNEXPECTED);
    return parsed.data;
  };

  return {
    async get(path, schema, options = {}) {
      const { status, body } = await send("GET", path, { query: options.query, signal: options.signal });
      return validated(schema, status, body);
    },
    async post(path, payload, schema) {
      const { status, body } = await send("POST", path, { body: payload });
      return schema ? validated(schema, status, body) : undefined;
    },
    async put(path, payload, schema) {
      const { status, body } = await send("PUT", path, { body: payload });
      return schema ? validated(schema, status, body) : undefined;
    },
    async postPublic(path, payload, schema) {
      const { status, body } = await send("POST", path, { body: payload, anonymous: true });
      return schema ? validated(schema, status, body) : undefined;
    },
  };
}
