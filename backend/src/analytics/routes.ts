import express, { Router, type Request, type RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { rateLimit, type RateLimitStore } from "../rateLimit/store.js";
import { verifyAccess } from "../security/tokens.js";
import { hash, hmac, safeEqual } from "../utils/crypto.js";
import { AppError, assert, notFound } from "../utils/errors.js";
import { clientIp, locate } from "./network.js";
import { codeSchema, rangeSchema, visitSchema } from "./schemas.js";
import { recordVisit, summary } from "./service.js";

const MINIMUM_CODE = 12;
const dashboardOpen = () => env.ADMIN_DASHBOARD_CODE.length >= MINIMUM_CODE;
// Bound to the current code: changing it signs the dashboard out everywhere.
const adminKey = () =>
  hmac("insights:" + env.ADMIN_DASHBOARD_CODE, env.JWT_ACCESS_SECRET);
const claims = { issuer: "loop-api", audience: "loop-insights" } as const;

const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!dashboardOpen()) return next(notFound());
  try {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
    jwt.verify(token ?? "", adminKey(), { ...claims, algorithms: ["HS256"] });
    next();
  } catch {
    // 403, not 401: a 401 means "refresh the customer session" in this app.
    next(new AppError(403, "INSIGHTS_LOCKED", "Enter the dashboard code."));
  }
};

function signedInUser(req: Request) {
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return null;
  try {
    return verifyAccess(token);
  } catch {
    return null;
  }
}

export function insightsRoutes(
  store: RateLimitStore,
  warn: (message: string) => void = () => {},
) {
  const router = Router();
  router.use(rateLimit(store, "insights", 1200, 60000));
  router.use(express.json({ limit: "8kb" }));

  router.post("/visit", async (req, res) => {
    if (!env.ANALYTICS_ENABLED) {
      res.status(202).json({ data: { enabled: false } });
      return;
    }
    const input = visitSchema.parse(req.body);
    const ip = clientIp(req);
    const used = await store.increment("insights-visit:" + ip, 60000);
    assert(used.count <= 60, 429, "RATE_LIMITED", "Too many requests.");
    await recordVisit(
      input,
      {
        userId: signedInUser(req),
        userAgent: (req.get("user-agent") ?? "").slice(0, 400),
        ip,
        location: await locate(req, ip),
      },
      warn,
    );
    res.status(202).json({ data: { enabled: true } });
  });

  router.post(
    "/login",
    // A cap across all addresses, because forwarded addresses can be forged.
    async (_req, _res, next) => {
      const used = await store.increment("insights-login-all", 900000);
      next(
        used.count > 50
          ? new AppError(429, "RATE_LIMITED", "Too many attempts. Try later.")
          : undefined,
      );
    },
    async (req, res) => {
      if (!dashboardOpen()) throw notFound();
      const used = await store.increment(
        "insights-login:" + clientIp(req),
        900000,
      );
      assert(
        used.count <= 5,
        429,
        "RATE_LIMITED",
        "Too many attempts. Try again in 15 minutes.",
      );
      const { code } = codeSchema.parse(req.body);
      assert(
        safeEqual(hash(code), hash(env.ADMIN_DASHBOARD_CODE)),
        403,
        "INVALID_CODE",
        "That code is not correct.",
      );
      res.json({
        data: {
          token: jwt.sign({}, adminKey(), {
            ...claims,
            algorithm: "HS256",
            expiresIn: "30m",
          }),
        },
      });
    },
  );

  router.get("/summary", requireAdmin, async (req, res) =>
    res.json({ data: await summary(rangeSchema.parse(req.query).days) }),
  );

  router.use((_req, _res, next) => next(notFound()));
  return router;
}
