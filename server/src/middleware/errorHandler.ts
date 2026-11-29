import type { ErrorRequestHandler } from "express";
import type { Logger } from "pino";

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error, request, response, _next) => {
    logger.error({ err: error }, "HTTP request failed");
    if (error instanceof ApiError) {
      response
        .status(error.statusCode)
        .json({ error: { code: error.code, message: error.message } });
      return;
    }
    if (request.path.startsWith("/api")) {
      response.status(500).json({
        error: { code: "INTERNAL_ERROR", message: "Internal server error." },
      });
      return;
    }
    response.status(500).json({ error: "Internal server error" });
  };
}
