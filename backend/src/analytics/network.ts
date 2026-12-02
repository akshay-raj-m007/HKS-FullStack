import { isIP } from "node:net";
import type { Request } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { MemoryCache } from "../services/cache.js";

const first = (value: string | undefined) => value?.split(",")[0].trim();

/** Best-effort visitor address for analytics only. Forwarded headers can be
 * forged by calling the API directly, so never use this for authorization. */
export function clientIp(req: Request) {
  const candidates =
    env.NODE_ENV === "production"
      ? [
          first(req.get("x-vercel-forwarded-for")),
          first(req.get("x-forwarded-for")),
          first(req.get("x-real-ip")),
          req.ip,
        ]
      : [req.ip];
  return candidates.find((value) => value && isIP(value)) ?? null;
}

export function isPublicIp(ip: string) {
  const value = ip.replace(/^::ffff:/i, "");
  if (isIP(value) === 4)
    return !/^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
      value,
    );
  return !/^(::1?$|f[cd]|fe80)/i.test(value);
}

export interface Location {
  country: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
}

const lookupSchema = z.object({
  success: z.literal(true),
  country: z.string().max(80).optional(),
  region: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  connection: z
    .object({
      isp: z.string().max(150).optional(),
      org: z.string().max(150).optional(),
    })
    .optional(),
});
const cache = new MemoryCache<Location>();

function header(req: Request, name: string) {
  const value = req.get(name);
  if (!value || env.NODE_ENV !== "production") return null;
  try {
    return decodeURIComponent(value).slice(0, 80);
  } catch {
    return null;
  }
}

export async function locate(
  req: Request,
  ip: string | null,
): Promise<Location> {
  const fromProxy: Location = {
    country: header(req, "x-vercel-ip-country"),
    region: header(req, "x-vercel-ip-country-region"),
    city: header(req, "x-vercel-ip-city"),
    isp: null,
  };
  if (env.IP_LOOKUP_PROVIDER !== "ipwhois" || !ip || !isPublicIp(ip))
    return fromProxy;
  const cached = cache.get(ip);
  if (cached) return cached;
  try {
    const response = await fetch("https://ipwho.is/" + encodeURIComponent(ip), {
      signal: AbortSignal.timeout(3000),
    });
    const found = lookupSchema.parse(await response.json());
    const location: Location = {
      country: found.country ?? fromProxy.country,
      region: found.region ?? fromProxy.region,
      city: found.city ?? fromProxy.city,
      isp: found.connection?.isp ?? found.connection?.org ?? null,
    };
    cache.set(ip, location, 86400000);
    return location;
  } catch {
    return fromProxy;
  }
}
