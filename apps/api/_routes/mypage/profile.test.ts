// GET, PATCH /api/mypage/profile: 본인 프로필 읽기와 일부 칸 저장. 호출자 토큰의 클라이언트로 본인 행만 다룬다(profiles RLS 와 같은 범위).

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
import { profile } from "#api/_routes/mypage/profile.js";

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
    // 발급 계정의 내 정보는 이메일 자리에 로그인 아이디를 보인다.
    expect(kit.calls[0]?.chain).toContainEqual([
      "select",
      [expect.stringContaining("username")],
    ]);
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
  test("받은 칸과 updated_at 만 본인 행에 update 한다", async () => {
    const r = await call("PATCH", {
      school_type: "고등학교",
      school_name: "다라고",
    });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ school_type: "고등학교", school_name: "다라고" });
    const update = kit.calls[0]?.chain.find(([m]) => m === "update");
    expect(update?.[1][0]).toMatchObject({
      school_type: "고등학교",
      school_name: "다라고",
    });
    expect(update?.[1][0]).toHaveProperty("updated_at");
    expect(update?.[1][0]).not.toHaveProperty("id");
    expect(kit.calls[0]?.chain).toContainEqual(["eq", ["id", ME]]);
    expect(kit.calls[0]?.chain).toContainEqual(["select", ["id"]]);
    expect(kit.calls[0]?.token).toBe(GOOD_TOKEN);
  });

  test("고친 행이 없으면 404 NOT_FOUND 다", async () => {
    kit.writes.profiles = { data: [], error: null };

    const r = await call("PATCH", { school_name: "x" });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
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
    const update = kit.calls[0]?.chain.find(([m]) => m === "update");
    expect(update?.[1][0]).toMatchObject({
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

describe("PATCH /api/mypage/profile 생년월일", () => {
  const readRow = (extra: Record<string, unknown> = {}) => {
    kit.rows.profiles = {
      data: {
        member_type: "student",
        birth_date: null,
        time_zone: "Asia/Seoul",
        ...extra,
      },
      error: null,
    };
  };
  const updates = () =>
    kit.calls.flatMap((call) =>
      call.chain.filter(([method]) => method === "update"),
    );

  test("학생이고 생년월일이 비어 있으면 저장한다(저장 전에 본인 행을 읽는다)", async () => {
    readRow();

    const r = await call("PATCH", { birth_date: "2010-03-04" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ birth_date: "2010-03-04" });
    expect(kit.calls[0]?.chain).toContainEqual(["eq", ["id", ME]]);
    expect(updates()[0]?.[1][0]).toMatchObject({
      birth_date: "2010-03-04",
    });
  });

  test("이미 생년월일이 있으면 409 BIRTH_DATE_LOCKED 이고 저장하지 않는다", async () => {
    readRow({ birth_date: "2010-03-04" });

    const r = await call("PATCH", { birth_date: "2011-01-01" });

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "BIRTH_DATE_LOCKED" });
    expect(updates()).toEqual([]);
  });

  test("학생이 아니면 403 NOT_STUDENT 이고 저장하지 않는다", async () => {
    readRow({ member_type: "parent" });

    const r = await call("PATCH", { birth_date: "2010-03-04" });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "NOT_STUDENT" });
    expect(updates()).toEqual([]);
  });

  test("프로필 행이 없으면 403 NOT_STUDENT 다", async () => {
    kit.rows.profiles = { data: null, error: null };

    const r = await call("PATCH", { birth_date: "2010-03-04" });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "NOT_STUDENT" });
  });

  test("오늘이나 미래 날짜는 저장된 시간대의 오늘로 가려 400 이다", async () => {
    readRow({ time_zone: "Pacific/Kiritimati" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    try {
      // Kiritimati(UTC+14)는 이미 12월 10일이라 12월 10일은 오늘이다.
      const today = await call("PATCH", { birth_date: "2026-12-10" });
      expect(today.status).toBe(400);
      expect(today.body).toMatchObject({ code: "VALIDATION_FAILED" });
      expect(updates()).toEqual([]);

      const yesterday = await call("PATCH", { birth_date: "2026-12-09" });
      expect(yesterday.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  test.each([
    ["WC160", 403, "NOT_STUDENT"],
    ["WC159", 400, "VALIDATION_FAILED"],
    ["WC161", 400, "BIRTH_DATE_NOT_UNDER14"],
  ])(
    "DB 가 생년월일 첫 입력을 %s 로 거절하면 %i %s 로 옮긴다",
    async (sqlstate, status, code) => {
      readRow();
      kit.writes.profiles = {
        data: null,
        error: Object.assign(new Error("rule"), { code: sqlstate }),
      };

      const r = await call("PATCH", { birth_date: "2010-03-04" });

      expect(r.status).toBe(status);
      expect(r.body).toMatchObject({ code });
    },
  );

  test("생년월일 없이 보낸 저장은 본인 행을 미리 읽지 않는다", async () => {
    const r = await call("PATCH", { school_name: "x" });

    expect(r.status).toBe(200);
    expect(kit.calls).toHaveLength(1);
  });

  test("미리 읽기 오류는 500 이다", async () => {
    kit.rows.profiles = { data: null, error: new Error("boom") };

    const r = await call("PATCH", { birth_date: "2010-03-04" });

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
