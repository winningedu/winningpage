// GET, PATCH /api/mypage/profile: 본인 프로필 읽기와 일부 칸 저장. 호출자 토큰의 클라이언트로 본인 행만 다룬다(profiles RLS 와 같은 범위).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "../../_lib/mypage/mypage.testkit.js";

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { profile } from "./profile.js";

const app = createRootApp().route("/api/mypage/profile", profile);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/profile", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json(), res };
};

const ROW = {
  id: ME,
  name: "김학생",
  email: "a@example.com",
  phone: "01012345678",
  guardian_phone: null,
  region: "서울",
  school_type: "고등학교",
  school_name: "가나고",
  member_type: "student",
  role: "user",
  birth_date: "2010-03-04",
  gender: "남",
  time_zone: "Asia/Seoul",
  marketing_agreed: true,
  ads_agreed: false,
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/mypage/profile", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(kit.calls).toEqual([]);
  });

  test("본인 행을 호출자 토큰의 클라이언트로 읽어 돌려준다(id 는 토큰의 사용자)", async () => {
    kit.rows.profiles = { data: ROW, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual(ROW);
    expect(kit.calls).toHaveLength(1);
    expect(kit.calls[0]).toMatchObject({ token: GOOD_TOKEN, name: "profiles" });
    expect(kit.calls[0]?.chain).toContainEqual(["eq", ["id", ME]]);
  });

  test("행이 없으면 404 NOT_FOUND 다", async () => {
    kit.rows.profiles = { data: null, error: null };

    const r = await call("GET");

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
  });

  test("읽기 오류는 500 이다", async () => {
    kit.rows.profiles = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });
});

describe("PATCH /api/mypage/profile", () => {
  test("받은 칸만 id 와 updated_at 을 붙여 본인 행에 upsert 한다", async () => {
    const r = await call("PATCH", {
      school_type: "고등학교",
      school_name: "다라고",
    });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ school_type: "고등학교", school_name: "다라고" });
    const upsert = kit.calls[0]?.chain.find(([m]) => m === "upsert");
    expect(upsert?.[1][0]).toMatchObject({
      id: ME,
      school_type: "고등학교",
      school_name: "다라고",
    });
    expect(upsert?.[1][0]).toHaveProperty("updated_at");
    expect(upsert?.[1][1]).toEqual({ onConflict: "id" });
    expect(kit.calls[0]?.token).toBe(GOOD_TOKEN);
  });

  test("본문의 id 나 role 같은 다른 칸은 400 이고 저장하지 않는다", async () => {
    const r = await call("PATCH", { id: "someone-else", school_name: "x" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.calls).toEqual([]);
  });

  test("빈 본문은 400 이다", async () => {
    const r = await call("PATCH", {});

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("올바르지 않은 시간대는 400 이다", async () => {
    const r = await call("PATCH", { time_zone: "Mars/Olympus" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.calls).toEqual([]);
  });

  test("수신 동의와 시간대를 저장한다", async () => {
    const r = await call("PATCH", {
      marketing_agreed: false,
      time_zone: "America/New_York",
    });

    expect(r.status).toBe(200);
    const upsert = kit.calls[0]?.chain.find(([m]) => m === "upsert");
    expect(upsert?.[1][0]).toMatchObject({
      id: ME,
      marketing_agreed: false,
      time_zone: "America/New_York",
    });
  });

  test("저장 오류는 500 이다", async () => {
    kit.writes.profiles = {
      data: null,
      error: Object.assign(new Error("rls"), { code: "42501" }),
    };

    const r = await call("PATCH", { school_name: "x" });

    expect(r.status).toBe(500);
  });
});

describe("메서드", () => {
  test("GET, PATCH 가 아니면 405 와 Allow 를 준다", async () => {
    const res = await app.request("/api/mypage/profile", {
      method: "DELETE",
      headers: AUTH,
    });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, PATCH");
  });
});
