import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import type { ChatRepository } from "../../modules/chat/prismaChatRepository";
import { sessionIdSchema } from "../../modules/chat/messageSchema";
import { ApiError } from "../../middleware/errorHandler";

const feedbackSchema = z.object({
  rating: z.enum(["up", "down"]),
  comment: z.string().trim().max(1000).optional(),
});
const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
});

function asyncRoute(
  handler: (
    request: Request,
    response: Response,
    next: NextFunction,
  ) => Promise<void>,
): RequestHandler {
  return (request, response, next) => {
    void handler(request, response, next).catch(next);
  };
}

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "GlowMinds API",
    version: "1.0.0",
    description: "Session history, feedback, and data deletion endpoints.",
  },
  paths: {
    "/api/admin/login": {
      post: {
        summary: "Create an admin session",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["password"],
                properties: { password: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Admin session created in an httpOnly cookie" },
          "401": { description: "Invalid password" },
          "429": { description: "Login rate limit exceeded" },
        },
      },
    },
    "/api/admin/analytics": {
      get: {
        summary: "Read privacy-safe aggregate dashboard data",
        security: [{ adminCookie: [] }],
        responses: {
          "200": { description: "Aggregate counts and latency percentiles" },
          "401": { description: "Admin login required" },
        },
      },
    },
    "/api/admin/logout": {
      post: {
        summary: "End an admin session",
        security: [{ adminCookie: [] }],
        responses: { "204": { description: "Admin session cleared" } },
      },
    },
    "/api/sessions/{id}/messages": {
      get: {
        summary: "Read a page of session messages",
        parameters: [
          {
            in: "path",
            name: "id",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            in: "query",
            name: "limit",
            schema: { type: "integer", minimum: 1, maximum: 100 },
          },
          { in: "query", name: "cursor", schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Message page" },
          "400": { description: "Invalid request" },
        },
      },
    },
    "/api/messages/{id}/feedback": {
      post: {
        summary: "Submit or update feedback for a bot reply",
        parameters: [
          {
            in: "path",
            name: "id",
            required: true,
            schema: { type: "string" },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["rating"],
                properties: {
                  rating: { type: "string", enum: ["up", "down"] },
                  comment: { type: "string", maxLength: 1000 },
                },
              },
            },
          },
        },
        responses: {
          "204": { description: "Feedback saved" },
          "404": { description: "Bot message not found" },
        },
      },
    },
    "/api/sessions/{id}": {
      delete: {
        summary: "Delete a session and all its messages and feedback",
        parameters: [
          {
            in: "path",
            name: "id",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          "204": { description: "Session deleted" },
          "400": { description: "Invalid session ID" },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      adminCookie: {
        type: "apiKey",
        in: "cookie",
        name: "glowminds_admin",
      },
    },
  },
} as const;

export function createApiRouter(repository: ChatRepository) {
  const router = Router();

  router.get(
    "/sessions/:id/messages",
    asyncRoute(async (request, response, next) => {
      const sessionId = sessionIdSchema.safeParse(request.params.id);
      const query = pageQuerySchema.safeParse(request.query);
      if (!sessionId.success || !query.success) {
        next(
          new ApiError(
            400,
            "INVALID_REQUEST",
            "Invalid session ID or page parameters.",
          ),
        );
        return;
      }

      const page = await repository.listMessages(
        sessionId.data,
        query.data.limit,
        query.data.cursor,
      );
      if (!page) {
        next(new ApiError(404, "SESSION_NOT_FOUND", "Session not found."));
        return;
      }
      response.json(page);
    }),
  );

  router.post(
    "/messages/:id/feedback",
    asyncRoute(async (request, response, next) => {
      const messageId = z.string().min(1).max(64).safeParse(request.params.id);
      const feedback = feedbackSchema.safeParse(request.body);
      if (!messageId.success || !feedback.success) {
        next(
          new ApiError(
            400,
            "INVALID_REQUEST",
            "Invalid message ID or feedback.",
          ),
        );
        return;
      }

      const saved = await repository.saveFeedback(
        messageId.data,
        feedback.data.rating,
        feedback.data.comment,
      );
      if (!saved) {
        next(new ApiError(404, "MESSAGE_NOT_FOUND", "Bot message not found."));
        return;
      }
      response.status(204).end();
    }),
  );

  router.delete(
    "/sessions/:id",
    asyncRoute(async (request, response, next) => {
      const sessionId = sessionIdSchema.safeParse(request.params.id);
      if (!sessionId.success) {
        next(new ApiError(400, "INVALID_REQUEST", "Invalid session ID."));
        return;
      }
      await repository.deleteSession(sessionId.data);
      response.status(204).end();
    }),
  );

  router.use((_request, _response, next) => {
    next(new ApiError(404, "NOT_FOUND", "API route not found."));
  });

  return router;
}
