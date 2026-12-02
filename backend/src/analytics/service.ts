import { randomUUID } from "node:crypto";
import { db } from "../repositories/db.js";
import { env } from "../config/env.js";
import { indianDay } from "../assistant/time.js";
import { describeDevice } from "./device.js";
import type { Location } from "./network.js";
import type { VisitInput } from "./schemas.js";

const ROW_LIMIT = 20000;
let nextPurge = 0;

async function purgeExpired() {
  if (Date.now() < nextPurge) return;
  nextPurge = Date.now() + 3600000;
  await db.visitorEvent.deleteMany({
    where: {
      createdAt: {
        lt: new Date(Date.now() - env.ANALYTICS_RETENTION_DAYS * 86400000),
      },
    },
  });
}

/** Keep record identifiers and query strings out of analytics. */
export const cleanPath = (path: string) =>
  path
    .split(/[?#]/)[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f-]{13,}/gi, ":id");

function cleanReferrer(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol)) return null;
    return url.origin + cleanPath(url.pathname);
  } catch {
    return null;
  }
}

export async function recordVisit(
  input: VisitInput,
  context: {
    userId: string | null;
    userAgent: string;
    ip: string | null;
    location: Location;
  },
  warn: (message: string) => void,
) {
  await purgeExpired();
  const { details } = input;
  const device = describeDevice(context.userAgent, details);
  const event = await db.visitorEvent.create({
    data: {
      id: randomUUID(),
      visitorId: input.visitorId,
      sessionId: input.sessionId,
      userId: context.userId,
      path: cleanPath(input.path),
      referrer: cleanReferrer(input.referrer),
      ip: context.ip,
      ...context.location,
      userAgent: context.userAgent,
      ...device,
      network:
        details.connection?.type ?? details.connection?.effectiveType ?? null,
      details,
    },
  });
  // Not awaited: a slow or unavailable Mixpanel must not delay anything.
  void forwardToMixpanel(event, warn);
  return event;
}

type Event = Awaited<ReturnType<typeof db.visitorEvent.create>>;

async function forwardToMixpanel(
  event: Event,
  warn: (message: string) => void,
) {
  if (!env.MIXPANEL_TOKEN) return;
  try {
    const response = await fetch(env.MIXPANEL_API_HOST + "/track?verbose=1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/plain" },
      signal: AbortSignal.timeout(4000),
      // Account phone numbers are intentionally never sent to Mixpanel.
      body: JSON.stringify([
        {
          event: "page_view",
          properties: {
            token: env.MIXPANEL_TOKEN,
            time: event.createdAt.getTime(),
            distinct_id: event.visitorId,
            $insert_id: event.id,
            // "ip" drives Mixpanel geolocation and is then discarded by it.
            ip: event.ip ?? "0",
            client_ip: event.ip,
            $browser: event.browser,
            $os: event.os,
            $device: event.deviceModel,
            device_type: event.deviceType,
            device_brand: event.deviceBrand,
            network: event.network,
            isp: event.isp,
            path: event.path,
            referrer: event.referrer,
            session_id: event.sessionId,
            app_user_id: event.userId,
            device_details: event.details,
          },
        },
      ]),
    });
    const result = (await response.json().catch(() => null)) as {
      status?: number;
    } | null;
    if (!response.ok || result?.status !== 1)
      warn("Mixpanel rejected an analytics event.");
  } catch {
    warn("Mixpanel could not be reached.");
  }
}

function ranked(values: (string | null)[], limit = 8) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = value || "Unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sorted = [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const rest = sorted.slice(limit).reduce((sum, item) => sum + item.count, 0);
  return rest
    ? [...sorted.slice(0, limit), { label: "Other", count: rest }]
    : sorted;
}

export async function summary(requestedDays: number) {
  await purgeExpired();
  const days = Math.min(requestedDays, env.ANALYTICS_RETENTION_DAYS);
  const now = Date.now();
  const calendar = Array.from({ length: days }, (_, index) =>
    indianDay(new Date(now - (days - 1 - index) * 86400000)),
  );
  const since = new Date(calendar[0] + "T00:00:00+05:30");
  const [events, allVisits, allVisitors, accounts, bookings, paidBookings] =
    await Promise.all([
      db.visitorEvent.findMany({
        where: { createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: ROW_LIMIT,
      }),
      db.visitorEvent.count(),
      db.visitorEvent.groupBy({ by: ["visitorId"] }),
      db.user.count(),
      db.booking.count(),
      db.booking.count({
        where: { status: { in: ["PROCESSING", "COMPLETED"] } },
      }),
    ]);
  const visitors = new Map<string, Event[]>();
  for (const event of events) {
    const list = visitors.get(event.visitorId);
    if (list) list.push(event);
    else visitors.set(event.visitorId, [event]);
  }
  // Events are newest first, so each list starts with the latest visit.
  const latest = [...visitors.values()].map((list) => list[0]);
  const recent = [...visitors.values()].slice(0, 100);
  const userIds = [
    ...new Set(
      recent.flatMap((list) =>
        list.flatMap((event) => (event.userId ? [event.userId] : [])),
      ),
    ),
  ];
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: {
      id: true,
      phone: true,
      createdAt: true,
      _count: { select: { bookings: true, addresses: true } },
    },
  });
  const daily = new Map(
    calendar.map((day) => [day, { visits: 0, visitors: new Set<string>() }]),
  );
  for (const event of events) {
    const bucket = daily.get(indianDay(event.createdAt));
    if (!bucket) continue;
    bucket.visits++;
    bucket.visitors.add(event.visitorId);
  }
  return {
    days,
    retentionDays: env.ANALYTICS_RETENTION_DAYS,
    truncated: events.length === ROW_LIMIT,
    mixpanel: !!env.MIXPANEL_TOKEN,
    totals: {
      visits: events.length,
      visitors: visitors.size,
      sessions: new Set(events.map((event) => event.sessionId)).size,
      signedInUsers: new Set(
        events.flatMap((event) => (event.userId ? [event.userId] : [])),
      ).size,
      todayVisitors: daily.get(calendar[calendar.length - 1])!.visitors.size,
      allVisits,
      allVisitors: allVisitors.length,
      accounts,
      bookings,
      paidBookings,
    },
    daily: calendar.map((day) => ({
      day,
      visits: daily.get(day)!.visits,
      visitors: daily.get(day)!.visitors.size,
    })),
    // Device and place breakdowns count each visitor once, using their latest visit.
    breakdowns: {
      deviceType: ranked(latest.map((e) => e.deviceType)),
      os: ranked(latest.map((e) => e.os)),
      browser: ranked(latest.map((e) => e.browser)),
      deviceModel: ranked(
        latest.map((e) =>
          [e.deviceBrand, e.deviceModel].filter(Boolean).join(" "),
        ),
      ),
      country: ranked(latest.map((e) => e.country)),
      city: ranked(latest.map((e) => e.city)),
      isp: ranked(latest.map((e) => e.isp)),
      network: ranked(latest.map((e) => e.network)),
      page: ranked(events.map((e) => e.path)),
      referrer: ranked(events.flatMap((e) => (e.referrer ? [e.referrer] : []))),
    },
    visitors: recent.map((list) => {
      const event = list[0];
      const userId = list.find((item) => item.userId)?.userId ?? null;
      const user = users.find((item) => item.id === userId);
      return {
        ...event,
        userId,
        visits: list.length,
        firstSeen: list[list.length - 1].createdAt,
        lastSeen: event.createdAt,
        pages: [...new Set(list.map((item) => item.path))].slice(0, 15),
        account: user
          ? {
              phone: user.phone.startsWith("demo:") ? "Demo guest" : user.phone,
              joined: user.createdAt,
              bookings: user._count.bookings,
              addresses: user._count.addresses,
            }
          : null,
      };
    }),
  };
}
