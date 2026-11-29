import { Router, type Request, type RequestHandler } from "express";
import { rateLimit, type Store } from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../../config/env";
import {
  createAdminSessionToken,
  isValidAdminSessionToken,
  verifyAdminPassword,
  type AdminAnalyticsProvider,
} from "../../modules/admin/admin";
import { ApiError } from "../../middleware/errorHandler";

const COOKIE_NAME = "glowminds_admin";
const COOKIE_TTL_MS = 8 * 60 * 60 * 1000;
const loginSchema = z.object({
  password: z.string().min(1).max(256),
});

function asyncRoute(handler: RequestHandler): RequestHandler {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function sessionToken(request: Request) {
  const cookie = request.headers.cookie;
  const item = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return item?.slice(COOKIE_NAME.length + 1);
}

export function createAdminRouter(
  config: AppConfig,
  analytics: AdminAnalyticsProvider,
  loginStore?: Store,
) {
  const router = Router();
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    ...(loginStore ? { store: loginStore } : {}),
    handler: (_request, response) => {
      response.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many login attempts. Please wait and try again.",
        },
      });
    },
  });

  router.post("/login", loginLimiter, (request, response, next) => {
    if (!config.ADMIN_PASSWORD) {
      next(
        new ApiError(503, "ADMIN_DISABLED", "Admin access is not configured."),
      );
      return;
    }
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      next(new ApiError(400, "INVALID_REQUEST", "Enter a valid password."));
      return;
    }
    if (!verifyAdminPassword(config.ADMIN_PASSWORD, parsed.data.password)) {
      next(new ApiError(401, "UNAUTHORIZED", "Password is incorrect."));
      return;
    }

    response.cookie(
      COOKIE_NAME,
      createAdminSessionToken(config.ADMIN_PASSWORD),
      {
        httpOnly: true,
        secure: config.NODE_ENV === "production",
        sameSite: config.NODE_ENV === "production" ? "none" : "lax",
        path: "/api/admin",
        maxAge: COOKIE_TTL_MS,
      },
    );
    response.status(200).json({ authenticated: true });
  });

  router.post("/logout", (_request, response) => {
    response.clearCookie(COOKIE_NAME, {
      httpOnly: true,
      secure: config.NODE_ENV === "production",
      sameSite: config.NODE_ENV === "production" ? "none" : "lax",
      path: "/api/admin",
    });
    response.status(204).end();
  });

  router.get("/session", (request, response) => {
    response.json({
      authenticated: isValidAdminSessionToken(
        config.ADMIN_PASSWORD,
        sessionToken(request),
      ),
    });
  });

  router.get(
    "/analytics",
    asyncRoute(async (request, response, next) => {
      if (
        !isValidAdminSessionToken(config.ADMIN_PASSWORD, sessionToken(request))
      ) {
        next(new ApiError(401, "UNAUTHORIZED", "Admin login is required."));
        return;
      }
      response.json(await analytics.getAnalytics());
    }),
  );

  return router;
}
