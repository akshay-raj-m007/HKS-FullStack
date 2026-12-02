import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { db } from "../src/repositories/db.js";
import { env } from "../src/config/env.js";
import { accessToken } from "../src/security/tokens.js";
import { describeDevice } from "../src/analytics/device.js";

const CODE = "owner-code-for-tests";
const original = { ...env };
const visit = (path = "/providers") => ({
  visitorId: randomUUID(),
  sessionId: randomUUID(),
  path,
  details: { language: "en-IN", connection: { effectiveType: "4g" } },
});
const PHONE_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const unlock = async (app: ReturnType<typeof createApp>) =>
  (await request(app).post("/api/insights/login").send({ code: CODE })).body
    .data.token as string;

beforeEach(async () => {
  Object.assign(env, original, {
    ANALYTICS_ENABLED: true,
    ADMIN_DASHBOARD_CODE: CODE,
    MIXPANEL_TOKEN: "",
    IP_LOOKUP_PROVIDER: "none",
  });
  await db.visitorEvent.deleteMany();
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  Object.assign(env, original);
  await db.visitorEvent.deleteMany();
  await db.$disconnect();
});

describe("visit recording", () => {
  it("stores nothing while disabled", async () => {
    env.ANALYTICS_ENABLED = false;
    const response = await request(createApp())
      .post("/api/insights/visit")
      .send(visit());
    expect(response.status).toBe(202);
    expect(response.body.data.enabled).toBe(false);
    expect(await db.visitorEvent.count()).toBe(0);
  });

  it("records the device, strips identifiers, and trusts only signed identity", async () => {
    const app = createApp(),
      userId = randomUUID();
    await request(app)
      .post("/api/insights/visit")
      .set("User-Agent", PHONE_UA)
      .auth(accessToken(userId), { type: "bearer" })
      .send(visit(`/orders/${randomUUID()}?addressId=secret`))
      .expect(202);
    await request(app)
      .post("/api/insights/visit")
      .auth("forged", { type: "bearer" })
      .send(visit())
      .expect(202);
    await request(app)
      .post("/api/insights/visit")
      .send({ ...visit(), userId })
      .expect(400);
    const events = await db.visitorEvent.findMany();
    expect(events).toHaveLength(2);
    expect(events.find((e) => e.userId === userId)).toMatchObject({
      path: "/orders/:id",
      deviceType: "Mobile",
      deviceBrand: "Samsung",
      deviceModel: "SM-S918B",
      os: "Android 14",
      network: "4g",
    });
    expect(events.filter((e) => e.userId === null)).toHaveLength(1);
  });

  it("forwards to Mixpanel without blocking when it fails", async () => {
    env.MIXPANEL_TOKEN = "test-project-token";
    const transport = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("offline"));
    await request(createApp())
      .post("/api/insights/visit")
      .send(visit())
      .expect(202);
    expect(transport).toHaveBeenCalledOnce();
    const [url, options] = transport.mock.calls[0];
    expect(url).toBe("https://api.mixpanel.com/track?verbose=1");
    const [event] = JSON.parse(String(options!.body));
    expect(event.properties.token).toBe("test-project-token");
    expect(await db.visitorEvent.count()).toBe(1);
  });

  it("does not spend the application's own request quota", async () => {
    const response = await request(createApp())
      .post("/api/insights/visit")
      .send(visit());
    expect(response.headers["ratelimit-limit"]).toBe("1200");
  });
});

describe("owner dashboard access", () => {
  it("stays closed without a long enough code", async () => {
    env.ADMIN_DASHBOARD_CODE = "short";
    const app = createApp();
    await request(app)
      .post("/api/insights/login")
      .send({ code: "short" })
      .expect(404);
    await request(app).get("/api/insights/summary").expect(404);
  });

  it("rejects missing, wrong and customer credentials", async () => {
    const app = createApp(),
      customer = accessToken(randomUUID());
    await request(app).get("/api/insights/summary").expect(403);
    await request(app)
      .get("/api/insights/summary")
      .auth(customer, { type: "bearer" })
      .expect(403);
    await request(app)
      .post("/api/insights/login")
      .send({ code: "not-the-owner-code" })
      .expect(403);
    const admin = await unlock(app);
    await request(app)
      .get("/api/me")
      .auth(admin, { type: "bearer" })
      .expect(401);
    env.ADMIN_DASHBOARD_CODE = CODE + "-rotated";
    await request(app)
      .get("/api/insights/summary")
      .auth(admin, { type: "bearer" })
      .expect(403);
  });

  it("limits code guessing", async () => {
    const app = createApp();
    for (let attempt = 0; attempt < 5; attempt++)
      await request(app)
        .post("/api/insights/login")
        .send({ code: "wrong-guess-" + attempt })
        .expect(403);
    await request(app)
      .post("/api/insights/login")
      .send({ code: CODE })
      .expect(429);
  });

  it("summarises visitors for the owner", async () => {
    const app = createApp(),
      returning = visit();
    for (const body of [returning, returning, visit("/orders")])
      await request(app).post("/api/insights/visit").send(body).expect(202);
    const response = await request(app)
      .get("/api/insights/summary?days=7")
      .auth(await unlock(app), { type: "bearer" })
      .expect(200);
    expect(response.body.data.totals).toMatchObject({
      visits: 3,
      visitors: 2,
      todayVisitors: 2,
    });
    expect(response.body.data.daily).toHaveLength(7);
    expect(response.body.data.visitors).toHaveLength(2);
  });
});

describe("device reading", () => {
  it("does not invent models that browsers hide", () => {
    expect(
      describeDevice(
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36",
      ),
    ).toMatchObject({ deviceModel: null, os: "Android" });
    expect(
      describeDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1",
      ),
    ).toMatchObject({
      deviceModel: "iPhone",
      deviceBrand: "Apple",
      os: "iOS 17",
      browser: "Safari 17",
    });
  });
});
