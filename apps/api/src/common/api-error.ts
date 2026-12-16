import { HttpException } from "@nestjs/common";

/** An error with a stable machine-readable code, returned as `{ error: { code, message } }`. */
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string
  ) {
    super({ code, message }, status);
  }
}

export const notFound = (code: string, message: string) => new ApiError(404, code, message);
export const forbidden = (code: string, message: string) => new ApiError(403, code, message);
export const badRequest = (code: string, message: string) => new ApiError(400, code, message);
