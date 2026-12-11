// POST /api/diagnosis/access 사이트별 판정.
// 위닝은 무료 1회와 이용권으로, 스쿨멘토는 무료 1회 없이 기관 설정과 한도로만 판정한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { diagnosisAccess } from "#api/_routes/diagnosis/access.js";

let db: FakeDb;
let fromTables: string[];
const gate: { release: (() => void) | null } = { release: null };
const releaseHeld = () => gate.release?.();

const tenantRow = (over: Record<string, unknown> = {}) => ({
  allowed: true,
  deny_reason: null,
  month_used: 0,
  month_limit: null,
  month_remaining: null,
  term_used: 0,
  term_limit: null,
  term_remaining: null,
  month_resets_on: "2026-12-01",
  term_resets_on: null,
  ...over,
});

function setup(
  row: Record<string, unknown> = tenantRow(),
  attempts: Record<string, unknown>[] = [],
  holdEntitlement = false,
) {
  db = createFakeDb({
    tables: { diagnosis_attempts: attempts },
    rpcs: {
      fn_tenant_usage_state: () => [row],
      fn_program_access_state: () => [
        {
          allowed: false,
          program_key: "diagnose",
          reason: null,
          expires_at: null,
        },
      ],
    },
  });
  const supabase = createFakeSupabase(db);
  const baseFrom = supabase.from;
  fromTables = [];
  supabase.from = (table: string) => {
    fromTables.push(table);
    return Object.assign(baseFrom(table), { in: () => baseFrom(table) });
  };
  if (holdEntitlement) {
    const baseRpc = supabase.rpc;
    supabase.rpc = async (name: string, args: Record<string, unknown>) => {
      if (name === "fn_program_access_state") {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
      return baseRpc(name, args);
    };
  }
  Object.assign(supabase.auth, {
    getUser: async () => ({ data: { user: { id: "me" } }, error: null }),
  });
  state.db = supabase;
}

const app = createRootApp().route("/api/diagnosis/access", diagnosisAccess);

const access = async (
  headers: Record<string, string> = { authorization: "Bearer t" },
  method = "POST",
) => {
  const res = await app.request("/api/diagnosis/access", { method, headers });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("diagnosis/access 위닝", () => {
  test("무료 1회가 남아 있으면 허용하고 기관 상태는 읽지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup();
    const res = await access();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      allowed: true,
      freeAvailable: true,
      quotaRemaining: null,
      quotaTotal: null,
      planEndsAt: null,
    });
    expect(db.rpcCalls.map((c) => c.name)).not.toContain(
      "fn_tenant_usage_state",
    );
  });

  test("무료 1회를 썼고 이용권이 없으면 막는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup(tenantRow(), [{ id: "a1", profile_id: "me", kind: "free" }]);
    const res = await access();
    expect(res.body).toMatchObject({ allowed: false, freeAvailable: false });
  });

  test("무료 사용 이력 읽기, 이용권 판정, 회차 읽기를 함께 시작한다", async () => {
    vi.stubEnv("SITE", "winning");
    gate.release = null;
    setup(tenantRow(), [], true);
    const pending = access();
    await vi.waitFor(() => {
      expect(gate.release).not.toBeNull();
      expect(fromTables).toContain("diagnosis_attempts");
      expect(fromTables).toContain("program_access");
    });
    releaseHeld();
    expect((await pending).status).toBe(200);
  });
});

describe("diagnosis/access 인증과 메서드", () => {
  test("토큰이 없으면 401 problem", async () => {
    setup();
    const res = await access({});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    setup();
    const res = await access({ authorization: "Bearer t" }, "GET");
    expect(res.status).toBe(405);
    expect(res.res.headers.get("allow")).toBe("POST");
  });
});

describe("diagnosis/access 스쿨멘토", () => {
  beforeEach(() => vi.stubEnv("SITE", "schoolmentor"));

  test("무료 1회를 주지 않고 기관이 허용하면 허용한다", async () => {
    setup();
    const res = await access();
    expect(res.body).toEqual({
      allowed: true,
      freeAvailable: false,
      quotaRemaining: null,
      quotaTotal: null,
      planEndsAt: null,
      tenantReason: null,
    });
  });

  test.each(["catch_all", "disabled", "outside_period", "grace"])(
    "%s 는 막고 tenantReason 을 준다",
    async (reason) => {
      setup(tenantRow({ allowed: false, deny_reason: reason }));
      const res = await access();
      expect(res.body).toMatchObject({
        allowed: false,
        freeAvailable: false,
        tenantReason: reason,
      });
    },
  );

  test.each([
    ["month_cap", { month_limit: 3, month_remaining: 0 }],
    ["term_cap", { term_limit: 3, term_remaining: 0 }],
  ])("%s 는 시작 지점이라 여기서 막는다", async (reason, extra) => {
    setup(tenantRow({ allowed: false, deny_reason: reason, ...extra }));
    const res = await access();
    expect(res.body).toMatchObject({
      allowed: false,
      quotaRemaining: 0,
      tenantReason: reason,
    });
  });
});
