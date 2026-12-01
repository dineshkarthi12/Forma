import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { ApiErrorBody, ErrorCode } from "@forma/shared";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  QUOTA_EXCEEDED: 402,
  PROVIDER_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** Throw this for every expected failure; the filter renders a consistent JSON body. */
export class ApiError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly details?: unknown) {
    super(message);
  }
  get status() {
    return STATUS[this.code];
  }
}

export const notFound = (what = "Resource") => new ApiError("NOT_FOUND", `${what} not found`);
export const forbidden = (msg = "You do not have permission to do that") => new ApiError("FORBIDDEN", msg);

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private log = new Logger("API");

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const requestId = (req.headers["x-request-id"] as string) || randomUUID();
    let status = 500;
    let body: ApiErrorBody = { error: { code: "INTERNAL", message: "Something went wrong", requestId } };
    if (exception instanceof ApiError) {
      status = exception.status;
      body = { error: { code: exception.code, message: exception.message, details: exception.details, requestId } };
    } else if (exception instanceof ThrottlerException) {
      status = 429;
      body = { error: { code: "RATE_LIMITED", message: "Too many requests — please slow down", requestId } };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const code: ErrorCode =
        status === 404 ? "NOT_FOUND" : status === 413 ? "PAYLOAD_TOO_LARGE" : status === 401 ? "UNAUTHENTICATED" : status === 403 ? "FORBIDDEN" : status < 500 ? "VALIDATION_FAILED" : "INTERNAL";
      body = { error: { code, message: exception.message, requestId } };
    } else if ((exception as { type?: string })?.type === "entity.too.large") {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      body = { error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large", requestId } };
    }
    if (status >= 500) this.log.error(`${req.method} ${req.url} [${requestId}]`, (exception as Error)?.stack ?? String(exception));
    res.status(status).json(body);
  }
}
