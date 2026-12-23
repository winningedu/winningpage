// publicRoute() 미들웨어: 인증 없는 라우트의 동작.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createAdminFake } from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown, created: 0 }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => {
    kit.created += 1;
    return kit.admin;
  },
}));

import { routeAuth } from "#api/_lib/hono/admin.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { createRootApp } from "#api/_lib/hono/root.js";

const OPTIONS = {
  unhandledMessage: "데모를 처리하지 못했어요.",
  logLabel: "[demo]",
  headers: { "Cache-Control": "no-store" },
};

const guard = publicRoute(OPTIONS);

const app = createRootApp().route(
  "/api/demo",
  publicFactory
    .createApp()
    .get("/", guard, (c) =>
      c.json({
        timeZone: c.var.timeZone ?? null,
        userId: c.var.userId ?? null,
      }),
    )
    .post("/", guard, (c) => {
      const first = c.var.supabaseAdmin();
      const second = c.var.supabaseAdmin();
      return c.json({ same: first === second });
    })
    .get("/boom", guard, () => {
      throw new Error("db down");
    })
    .all("/", methodNotAllowed("GET", "POST")),
);

beforeEach(() => {
  kit.admin = createAdminFake({ permissions: [] });
  kit.created = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("publicRoute()", () => {
  test("토큰 없이 핸들러까지 가고 headers 옵션을 싣는다", async () => {
    const response = await app.request("/api/demo");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ timeZone: null, userId: null });
  });

  test("DB 클라이언트는 핸들러가 처음 부를 때 한 번만 만든다", async () => {
    const unused = await app.request("/api/demo");
    expect(unused.status).toBe(200);
    expect(kit.created).toBe(0);
    const used = await app.request("/api/demo", { method: "POST" });
    expect(await used.json()).toEqual({ same: true });
    expect(kit.created).toBe(1);
  });

  test("X-Time-Zone 이 맞으면 c.var.timeZone 으로 넘긴다", async () => {
    const response = await app.request("/api/demo", {
      headers: { "x-time-zone": "Asia/Seoul" },
    });
    expect(await response.json()).toMatchObject({ timeZone: "Asia/Seoul" });
  });

  test("잘못된 X-Time-Zone 은 핸들러 전에 400 INVALID_TIME_ZONE 이고 headers 옵션이 실린다", async () => {
    const response = await app.request("/api/demo", {
      headers: { "x-time-zone": "Mars/Base" },
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ code: "INVALID_TIME_ZONE" });
  });

  test("미처리 예외는 unhandledMessage 의 500 problem 이다", async () => {
    const response = await app.request("/api/demo/boom");
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      status: 500,
      detail: "데모를 처리하지 못했어요.",
      code: "INTERNAL_ERROR",
    });
  });

  test("라우트 표 가드가 읽는 인증 모드는 none 이다", () => {
    expect(routeAuth(guard)).toEqual({ auth: "none" });
  });
});
