import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

import { log } from "./log.js";

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

export type RequestWithContext = Request & { requestId?: string };

/** Route pattern (e.g. /v1/practices/:practiceId/clients), never the raw URL. */
export function routeOf(req: Request): string {
  const route = (req as Request & { route?: { path?: string } }).route?.path;
  return route ? `${req.baseUrl ?? ""}${route}` : "unmatched";
}

/**
 * Gives each request an id (kept from X-Request-Id when it is safe), echoes
 * it back, and logs one line when the response finishes.
 */
export function requestContext(req: RequestWithContext, res: Response, next: NextFunction) {
  const incoming = req.header("x-request-id");
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  req.requestId = id;
  res.setHeader("X-Request-Id", id);
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    log.info("request", {
      method: req.method,
      route: routeOf(req),
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
      request_id: id,
    });
  });
  next();
}
