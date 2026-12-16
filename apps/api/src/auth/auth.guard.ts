import { type CanActivate, type ExecutionContext, Inject, Injectable, SetMetadata, createParamDecorator } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";

import { ApiError } from "../common/api-error.js";
import type { Identity } from "../db/database.js";
import { TOKEN_VERIFIER } from "../tokens.js";
import { TokenError, type TokenVerifier } from "./token-verifier.js";

const PUBLIC = "kashcare:public";

/** Marks a route that needs no signed-in user (health checks only). */
export const Public = () => SetMetadata(PUBLIC, true);

type AuthedRequest = Request & { identity?: Identity };

/** The verified caller of this request. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): Identity => {
  const identity = ctx.switchToHttp().getRequest<AuthedRequest>().identity;
  if (!identity) throw new ApiError(401, "not_authenticated", "Sign in to continue.");
  return identity;
});

const MESSAGES: Record<string, string> = {
  token_expired: "Your session has expired. Sign in again.",
  token_invalid: "Sign in to continue.",
  token_not_a_user: "Sign in with your KashCare account.",
};

/** Every route requires a valid Supabase access token unless marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.header("authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header);
    if (!match) throw new ApiError(401, "not_authenticated", "Sign in to continue.");
    try {
      req.identity = await this.verifier.verify(match[1]);
    } catch (error) {
      const code = error instanceof TokenError ? error.code : "token_invalid";
      throw new ApiError(401, code, MESSAGES[code]);
    }
    return true;
  }
}
