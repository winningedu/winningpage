// GET /api/mypage/service-grants: 나의 서비스 탭의 부여 원장과 회차 소비 원장.
// 두 조회는 옛 브라우저 조회(MyServicesTab)와 같은 사슬이다. 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "#api/_lib/mypage/mypage.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { serviceGrants } from "#api/_routes/mypage/service-grants.js";

const app = createRootApp().route("/api/mypage/service-grants", serviceGrants);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/service-grants", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const GRANT = {
  id: "g1",
  program_key: "suhaeng",
  granted_sessions: 6,
  granted_months: null,
  starts_at: "2026-11-01T00:00:00Z",
  expires_at: "2027-02-01T00:00:00Z",
  first_accessed_at: null,
};

describe("GET /api/mypage/service-grants", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 두 원장을 읽어 돌려준다", async () => {
    kit.rows.program_access_grants = { data: [GRANT], error: null };
    kit.rows.performance_credit_ledger = {
      data: [{ grant_id: "g1", delta: -1 }],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      grants: [GRANT],
      ledger: [{ grant_id: "g1", delta: -1 }],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "program_access_grants",
        chain: [
          [
            "select",
            [
              "id, program_key, granted_sessions, granted_months, starts_at, expires_at, first_accessed_at",
            ],
          ],
          ["eq", ["profile_id", ME]],
          ["is", ["revoked_at", null]],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "performance_credit_ledger",
        chain: [
          ["select", ["grant_id, delta"]],
          ["eq", ["profile_id", ME]],
        ],
      },
    ]);
  });

  test("부여가 없으면 빈 목록 둘이다", async () => {
    kit.rows.program_access_grants = { data: [], error: null };
    kit.rows.performance_credit_ledger = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ grants: [], ledger: [] });
  });

  test("부여 원장 조회 오류는 500 이다", async () => {
    kit.rows.program_access_grants = { data: null, error: new Error("boom") };
    kit.rows.performance_credit_ledger = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("소비 원장 조회 오류는 500 이다", async () => {
    kit.rows.program_access_grants = { data: [], error: null };
    kit.rows.performance_credit_ledger = {
      data: null,
      error: new Error("boom"),
    };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
