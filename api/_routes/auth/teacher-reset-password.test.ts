// POST /api/auth/teacher-reset-password 계약 검증(결정 103). 휴대폰 인증으로 선생님 비밀번호를 다시 정한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (...names: string[]) =>
    process.env[names[0] as string] ?? "env-value",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: kit.signIn } }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { teacherResetPassword } from "#api/_routes/auth/teacher-reset-password.js";

const app = createRootApp().route(
  "/api/auth/teacher-reset-password",
  teacherResetPassword,
);

const LOGIN_ID = "ABCD2345XY7Z9K";
const PHONE = "01012345678";
const PW = "NewPass123";

async function post(body: unknown) {
  const response = await app.request("/api/auth/teacher-reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const TEACHER = {
  id: "teacher-1",
  tenant_id: "tenant-1",
  profile_id: "profile-1",
  login_id: LOGIN_ID,
  phone: PHONE,
  status: "active",
  role: "homeroom",
};

beforeEach(() => {
  kit.state = createKitState();
  kit.state.rows.phone_verifications = (f) =>
    f.id ? [{ id: "v1" }] : { id: "v1", verified_at: new Date().toISOString() };
  kit.state.rows.teachers = (f) => matchRows([TEACHER], f)[0] ?? null;
  kit.signIn.mockReset();
  kit.signIn.mockResolvedValue({
    data: { session: { access_token: "new-access" } },
    error: null,
  });
  kit.signOut = vi.fn(async () => {
    kit.state.events.push("auth:signOut");
    return { error: null };
  });
  (kit.state.auth as Record<string, unknown>).signOut = kit.signOut;
  process.env.SITE = "schoolmentor";
});

afterEach(() => {
  delete process.env.SITE;
  vi.restoreAllMocks();
});

describe("POST /api/auth/teacher-reset-password", () => {
  test("위닝 사이트도 스쿨멘토와 같이 처리한다(형식이 틀리면 404 가 아니라 400)", async () => {
    process.env.SITE = "winning";

    const r = await post({});

    expect(r.status).toBe(400);
  });

  test("위닝 사이트에서도 성공하면 비밀번호를 바꾼다", async () => {
    process.env.SITE = "winning";
    kit.state.rpc.fn_teacher_password_set = () => ({ data: null, error: null });

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({});
    expect(kit.state.auth.updateUserById).toHaveBeenCalledWith("profile-1", {
      password: PW,
    });
  });

  test.each([
    [
      "아이디 형식이 틀리면",
      { loginId: "abc", phone: PHONE, password: PW },
      "VALIDATION_FAILED",
    ],
    [
      "휴대폰 번호 형식이 틀리면",
      { loginId: LOGIN_ID, phone: "123", password: PW },
      "VALIDATION_FAILED",
    ],
    [
      "비밀번호에 숫자가 없으면",
      { loginId: LOGIN_ID, phone: PHONE, password: "OnlyLetters" },
      "PASSWORD_NO_DIGIT",
    ],
    ["본문이 비어 있으면", {}, "VALIDATION_FAILED"],
  ])("%s 400 이고 아무것도 읽지 않는다", async (_name, body, code) => {
    const r = await post(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code });
    if (code === "VALIDATION_FAILED") {
      expect(r.body).toMatchObject({
        errors: expect.arrayContaining([
          expect.objectContaining({ message: "입력한 내용을 확인해 주세요." }),
        ]),
      });
    }
    expect(kit.state.reads).toEqual([]);
  });

  test("비밀번호 규칙 위반은 서버 규칙 코드와 문구를 돌려준다", async () => {
    const r = await post({
      loginId: LOGIN_ID,
      phone: PHONE,
      password: "OnlyLetters",
    });

    expect(r.body).toMatchObject({
      code: "PASSWORD_NO_DIGIT",
      detail: "비밀번호에 숫자를 포함해 주세요.",
    });
  });

  test("아이디는 앞뒤 공백과 소문자를 허용하고 번호는 숫자만 남겨 교사를 조회한다", async () => {
    const seen: Record<string, unknown>[] = [];
    kit.state.rows.teachers = (f) => {
      seen.push(f);
      return null;
    };

    await post({
      loginId: ` ${LOGIN_ID.toLowerCase()} `,
      phone: "010-1234-5678",
      password: PW,
    });

    expect(seen[0]).toMatchObject({
      login_id: LOGIN_ID,
      phone: PHONE,
      status: "active",
    });
  });

  test("인증 행이 없으면(없음, 이미 소비됨) VERIFICATION_EXPIRED 와 안내 문구를 돌려준다", async () => {
    kit.state.rows.phone_verifications = () => null;

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "VERIFICATION_EXPIRED",
      detail: "인증 시간이 지났어요. 인증번호를 다시 받아 주세요.",
    });
  });

  test("인증한 지 10분이 지났으면 VERIFICATION_EXPIRED 이고 교사를 조회하지 않는다", async () => {
    kit.state.rows.phone_verifications = () => ({
      id: "v1",
      verified_at: new Date(Date.now() - 10 * 60 * 1000 - 1000).toISOString(),
    });

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.body).toMatchObject({ code: "VERIFICATION_EXPIRED" });
    expect(kit.state.reads.map((x) => x.table)).toEqual([
      "phone_verifications",
    ]);
  });

  test.each([
    ["번호가 다르면", { phone: "01099998888" }, TEACHER],
    ["아이디가 다르면", { loginId: "ZZZZ2345XY7Z9K" }, TEACHER],
    ["비활성 교사면", {}, { ...TEACHER, status: "inactive" }],
    ["삭제된 교사면", {}, { ...TEACHER, deleted_at: "2026-11-01T00:00:00Z" }],
    ["계정(profile_id)이 없는 교사면", {}, { ...TEACHER, profile_id: null }],
  ])(
    "%s TEACHER_NOT_MATCHED 이고 인증을 소비하지 않는다",
    async (_name, over, teacher) => {
      // 실제 DB 처럼 eq 에 더해 is(deleted_at, null) 과 not(profile_id, is, null) 도 걸린 대로 걸러 낸다.
      kit.state.rows.teachers = (f) => {
        const row = teacher as Record<string, unknown>;
        const keep = kit.state.nullFilters
          .filter((n) => n.table === "teachers")
          .every((n) =>
            n.method === "is"
              ? row[n.args[0] as string] == null
              : row[n.args[0] as string] != null,
          );
        return keep ? (matchRows([teacher], f)[0] ?? null) : null;
      };

      const r = await post({
        loginId: LOGIN_ID,
        phone: PHONE,
        password: PW,
        ...over,
      });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({
        code: "TEACHER_NOT_MATCHED",
        detail: "아이디와 휴대폰 번호를 다시 확인해 주세요.",
      });
      expect(kit.state.updates).toEqual([]);
      expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
    },
  );

  test("성공하면 Auth 비밀번호를 바꾸고 임시 상태를 지우고 모든 세션을 끝내고 감사 로그를 남긴다(잠금 행은 비밀번호 변경 트리거가 지운다)", async () => {
    const rpcArgs: Record<string, unknown>[] = [];
    kit.state.rpc.fn_teacher_password_set = (args) => {
      rpcArgs.push(args);
      return { data: null, error: null };
    };

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({});
    expect(kit.state.auth.updateUserById).toHaveBeenCalledWith("profile-1", {
      password: PW,
    });
    expect(rpcArgs).toEqual([
      { p_teacher_id: "teacher-1", p_tenant: "tenant-1" },
    ]);
    expect(kit.state.deletes).toEqual([]);
    expect(kit.signIn).toHaveBeenCalledWith({
      email: `${LOGIN_ID.toLowerCase()}@teacher.schoolmentor.kr`,
      password: PW,
    });
    expect(kit.signOut).toHaveBeenCalledWith("new-access", "global");
    expect(kit.state.inserts).toHaveLength(1);
    expect(kit.state.inserts[0]).toMatchObject({
      table: "admin_access_logs",
      row: {
        action: "password_set",
        actor_kind: "teacher",
        actor_login_id: LOGIN_ID,
        teacher_id: "teacher-1",
        tenant_id: "tenant-1",
        target_id: "teacher-1",
        meta: { kind: "reset" },
      },
    });
    expect(
      kit.state.events.filter((e) => e !== "rpc:fn_console_actor"),
    ).toEqual([
      "update:phone_verifications",
      "auth:updateUserById",
      "auth:signOut",
      "rpc:fn_teacher_password_set",
      "insert:admin_access_logs",
    ]);
    expect(kit.state.updates).toEqual([
      {
        table: "phone_verifications",
        values: { consumed_at: expect.any(String) },
        filters: { id: "v1" },
      },
    ]);
  });

  test("Auth 비밀번호 교체가 실패하면 선점한 인증을 되돌리고 500 SAVE_FAILED 를 돌려준다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.auth.updateUserById.mockResolvedValueOnce({
      data: null,
      error: { message: "boom" },
    });

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "SAVE_FAILED" });
    expect(kit.state.updates.map((u) => u.values)).toEqual([
      { consumed_at: expect.any(String) },
      { consumed_at: null },
    ]);
    expect(kit.state.deletes).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("유출된 비밀번호면 선점한 인증을 되돌리고 400 PASSWORD_PWNED 를 돌려주며 이후 단계를 하지 않는다", async () => {
    kit.state.auth.updateUserById.mockResolvedValueOnce({
      data: null,
      error: { code: "weak_password", reasons: ["pwned"] },
    });

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "PASSWORD_PWNED",
      detail: "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.",
    });
    expect(kit.state.updates.map((u) => u.values)).toEqual([
      { consumed_at: expect.any(String) },
      { consumed_at: null },
    ]);
    expect(kit.state.deletes).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("선점 UPDATE 가 0행이면(동시에 다른 요청이 사용) VERIFICATION_EXPIRED 이고 비밀번호를 바꾸지 않는다", async () => {
    kit.state.rows.phone_verifications = (f) =>
      f.id ? [] : { id: "v1", verified_at: new Date().toISOString() };

    const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VERIFICATION_EXPIRED" });
    expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
  });

  describe.each([
    [
      "확인용 로그인",
      () =>
        kit.signIn.mockResolvedValueOnce({
          data: { session: null },
          error: { message: "boom" },
        }),
    ],
    [
      "전체 로그아웃",
      () => kit.signOut.mockResolvedValueOnce({ error: { message: "boom" } }),
    ],
  ])("세션 정리(%s)가 실패하면", (_name, breakStep) => {
    test("500 PASSWORD_CHANGED_REVOKE_FAILED 이고 인증은 되돌리지 않고 이후 단계를 하지 않는다", async () => {
      breakStep();

      const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

      expect(r.status).toBe(500);
      expect(r.body).toMatchObject({
        code: "PASSWORD_CHANGED_REVOKE_FAILED",
        detail:
          "비밀번호는 바뀌었어요. 다른 기기의 로그인은 끊지 못했으니 새 비밀번호로 로그인한 뒤 마이페이지에서 비밀번호를 한 번 더 바꿔 주세요.",
      });
      expect(kit.state.updates.map((u) => u.values)).toEqual([
        { consumed_at: expect.any(String) },
      ]);
      expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
      expect(kit.state.deletes).toEqual([]);
      expect(kit.state.inserts).toEqual([]);
    });
  });

  describe("세션 정리 뒤 마무리 단계가 실패해도", () => {
    const allLaterStepsRan = () => {
      expect(kit.state.events).toContain("rpc:fn_teacher_password_set");
      expect(kit.state.inserts).toHaveLength(1);
    };

    test("임시 상태 해제 rpc 가 실패하면 200 이고 감사 로그는 계속한다", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      kit.state.rpc.fn_teacher_password_set = () => ({
        data: null,
        error: { code: "XX000" },
      });

      const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

      expect(r.status).toBe(200);
      expect(r.body).toEqual({});
      allLaterStepsRan();
    });

    test("감사 로그 적재가 실패해도 200 이다", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      kit.state.insertErrors.admin_access_logs = { code: "XX000" };

      const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

      expect(r.status).toBe(200);
      expect(r.body).toEqual({});
      allLaterStepsRan();
    });
  });

  test.each([
    ["homeroom", "teacher"],
    ["school_admin", "school_admin"],
  ])(
    "역할이 %s 인 교사의 감사 로그는 actor_kind %s 로 남긴다",
    async (role, actorKind) => {
      kit.state.rows.teachers = (f) =>
        matchRows([{ ...TEACHER, role }], f)[0] ?? null;

      const r = await post({ loginId: LOGIN_ID, phone: PHONE, password: PW });

      expect(r.status).toBe(200);
      expect(kit.state.inserts[0]?.row).toMatchObject({
        actor_kind: actorKind,
      });
    },
  );
});
