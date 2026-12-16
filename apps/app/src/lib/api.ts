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
};

const NETWORK = "Can't reach KashCare. Check your connection and try again.";
const UNEXPECTED = "KashCare sent an unexpected response. Try again.";

export function createApiClient(baseUrl: string, getToken: TokenSource, fetchImpl: typeof fetch = fetch): ApiClient {
  return {
    async get(path, schema, options = {}) {
      const token = await getToken();
      if (!token) throw new ApiRequestError(401, "not_authenticated", "Sign in to continue.");
      const url = new URL(path, `${baseUrl}/`);
      for (const [key, value] of Object.entries(options.query ?? {})) {
        if (value !== undefined && value !== "") url.searchParams.set(key, value);
      }
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          signal: options.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
      } catch (error) {
        if ((error as Error).name === "AbortError") throw error;
        throw new ApiRequestError(0, "network_error", NETWORK);
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = apiErrorSchema.safeParse(body);
        if (parsed.success) throw new ApiRequestError(response.status, parsed.data.error.code, parsed.data.error.message);
        throw new ApiRequestError(response.status, "unexpected_response", UNEXPECTED);
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new ApiRequestError(response.status, "unexpected_response", UNEXPECTED);
      return parsed.data;
    },
  };
}
