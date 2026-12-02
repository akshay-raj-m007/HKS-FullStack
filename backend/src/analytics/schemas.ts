import { z } from "zod";
import { uuid } from "../validators/schemas.js";

const short = z.string().max(100);
const size = z.number().finite().min(0).max(100000);

export const visitSchema = z
  .object({
    visitorId: uuid,
    sessionId: uuid,
    path: z.string().startsWith("/").max(200),
    referrer: z.string().max(300).optional(),
    details: z
      .object({
        language: short.optional(),
        languages: z.array(short).max(6).optional(),
        timezone: short.optional(),
        screen: z
          .object({
            width: size,
            height: size,
            pixelRatio: size,
            colorDepth: size,
          })
          .strict()
          .optional(),
        viewport: z.object({ width: size, height: size }).strict().optional(),
        platform: short.optional(),
        platformVersion: short.optional(),
        architecture: short.optional(),
        bitness: short.optional(),
        model: short.optional(),
        brands: z.array(short).max(8).optional(),
        cores: size.optional(),
        memoryGb: size.optional(),
        touchPoints: size.optional(),
        connection: z
          .object({
            effectiveType: short.optional(),
            type: short.optional(),
            downlinkMbps: size.optional(),
            rttMs: size.optional(),
            saveData: z.boolean().optional(),
          })
          .strict()
          .optional(),
        colorScheme: z.enum(["light", "dark"]).optional(),
        installed: z.boolean().optional(),
        cookiesEnabled: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();
export type VisitInput = z.infer<typeof visitSchema>;

export const codeSchema = z
  .object({ code: z.string().min(1).max(200) })
  .strict();
export const rangeSchema = z
  .object({ days: z.coerce.number().int().min(1).max(365).default(30) })
  .strict();
