// POST /api/reset-password-by-phone 의 계정 고르기(chooseAccount)와 새 비밀번호 직접 설정.
// 위닝에듀와 스쿨멘토가 같은 경로를 쓴다(SITE 를 가리지 않는다).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  signIn: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (...names: string[]) =>
    process.env[names[0] as string] ?? "env-value",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: state.signIn } }),
}));

import { hashParam } from "#api/_lib/auth/login.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { PWNED_PASSWORD_MESSAGE } from "#api/_lib/pwnedPassword.js";
import { resetPasswordByPhone } from "#api/_routes/account/reset-password-by-phone.js";

const app = createRootApp().route(
  "/api/reset-password-by-phone",
  resetPasswordByPhone,
);

async function callRoute(body: Record<string, unknown>) {
  const response = await app.request("/api/reset-password-by-phone", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
    headers: Object.fromEntries(response.headers.entries()),
  };
}

let db: FakeDb;

const NEW_PASSWORD = "NewPass123!";

const reset = (extra: Record<string, unknown> = {}) =>
  callRoute({
    phone: "010-1234-5678",
    password: NEW_PASSWORD,
    ...extra,
  });

const verification = () => db.tables.phone_verifications?.[0];

beforeEach(() => {
  state.signIn.mockReset();
  state.signIn.mockResolvedValue({
    data: { session: { access_token: "new-access" } },
    error: null,
  });
  db = createFakeDb({
    tables: {
      tenants: [
        { id: "t-school", name: "한빛중학교" },
        { id: "t-academy", name: "새봄학원" },
      ],
      phone_verifications: [
        {
          id: "v1",
          phone: "01012345678",
          purpose: "reset_password",
          consumed_at: null,
          verified_at: new Date().toISOString(),
          created_at: "2026-11-06T00:00:00Z",
        },
      ],
      profiles: [
        {
          id: "p1",
          email: "first@example.com",
          username: "kimminsu",
          phone: "01012345678",
          member_type: "student",
          tenant_id: "t-school",
          created_at: "2026-01-01T00:00:00Z",
        },
        {
          id: "p2",
          email: "second@example.com",
          username: "kimmin2",
          phone: "010-1234-5678",
          member_type: "student",
          tenant_id: "t-academy",
          created_at: "2026-02-01T00:00:00Z",
        },
      ],
    },
  });
  state.db = createFakeSupabase(db);
});

describe("reset-password-by-phone chooseAccount", () => {
  test("계정이 1개여도 accountId 가 없으면 409 로 가린 계정을 보여주고 인증을 소비하지 않는다", async () => {
    db.tables.profiles?.pop();
    const res = await reset();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "choose_account",
      accounts: [
        {
          accountId: "p1",
          maskedId: "fi****@ex***.com",
          tenantName: "한빛중학교",
        },
      ],
    });
    expect(db.passwordUpdates).toEqual([]);
    expect(verification()?.consumed_at).toBeNull();
  });

  test("학부모 번호로 찾은 계정이 1개여도 확인을 받고, 확인하면 그 계정만 재설정한다", async () => {
    db.tables.profiles = [
      {
        id: "k1",
        email: "kid1@example.com",
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
        tenant_id: "t-school",
      },
    ];
    const first = await reset();
    expect(first.status).toBe(409);
    expect(first.body).toMatchObject({
      code: "choose_account",
      accounts: [{ accountId: "k1", maskedId: "ki****@ex***.com" }],
    });
    expect(verification()?.consumed_at).toBeNull();

    const second = await reset({ accountId: "k1" });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ found: true, via: "guardian_phone" });
    expect(db.passwordUpdates.map((u) => u.id)).toEqual(["k1"]);
  });

  test("chooseAccount 를 보내지 않아도 계정이 2개 이상이면 409 로 고르게 한다", async () => {
    const res = await reset();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "choose_account" });
    expect(db.passwordUpdates).toEqual([]);
    expect(verification()?.consumed_at).toBeNull();
  });

  test("계정이 2개 이상이고 accountId 가 없으면 409 로 고르게 하고 인증을 소비하지 않는다", async () => {
    const res = await reset({ chooseAccount: true });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "choose_account",
      accounts: [
        {
          accountId: "p1",
          maskedId: "fi****@ex***.com",
          tenantName: "한빛중학교",
        },
        {
          accountId: "p2",
          maskedId: "se****@ex***.com",
          tenantName: "새봄학원",
        },
      ],
    });
    expect(JSON.stringify(res.body)).not.toContain("kimmin");
    expect(db.passwordUpdates).toEqual([]);
    expect(verification()?.consumed_at).toBeNull();
  });

  test("선생님 계정은 가린 로그인 아이디로 보여준다", async () => {
    db.tables.profiles?.push({
      id: "p3",
      email: "teach012345678@teacher.schoolmentor.kr",
      username: "teach012345678",
      phone: "01012345678",
      member_type: "teacher",
      tenant_id: "t-school",
      created_at: "2026-03-01T00:00:00Z",
    });
    const res = await reset({ chooseAccount: true });
    expect((res.body as { accounts: unknown[] }).accounts[2]).toEqual({
      accountId: "p3",
      maskedId: "tea***********",
      tenantName: "한빛중학교",
    });
  });

  test("고른 accountId 의 계정만 재설정하고 인증을 소비한다", async () => {
    const res = await reset({ chooseAccount: true, accountId: "p2" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: true });
    expect(db.passwordUpdates.map((u) => u.id)).toEqual(["p2"]);
    expect(verification()?.consumed_at).not.toBeNull();
  });

  test("매치 목록에 없는 accountId 는 400 이고 아무것도 바꾸지 않는다", async () => {
    const res = await reset({ chooseAccount: true, accountId: "stranger" });
    expect(res.status).toBe(400);
    expect(db.passwordUpdates).toEqual([]);
    expect(verification()?.consumed_at).toBeNull();
  });

  test("chooseAccount 없이 보낸 accountId 도 매치 목록 안이면 그 계정을 재설정한다", async () => {
    const res = await reset({ accountId: "p2" });
    expect(res.status).toBe(200);
    expect(db.passwordUpdates.map((u) => u.id)).toEqual(["p2"]);
  });

  test("조회 뒤 다른 요청이 인증을 먼저 소비했으면 401 이고 비밀번호를 바꾸지 않는다", async () => {
    // 인증 조회 이후 계정 조회 시점에 다른 요청이 같은 인증을 소비한 상황.
    const profiles = db.tables.profiles ?? [];
    Object.defineProperty(db.tables, "profiles", {
      get() {
        const v = verification();
        if (v) v.consumed_at = "2026-11-06T00:00:01Z";
        return profiles;
      },
    });
    const res = await reset({ accountId: "p1" });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "phone_not_verified" });
    expect(db.passwordUpdates).toEqual([]);
  });

  test("비밀번호 갱신이 실패하면 선점한 인증을 되돌려 다시 시도할 수 있다", async () => {
    (
      state.db as {
        auth: { admin: { updateUserById: () => Promise<unknown> } };
      }
    ).auth.admin.updateUserById = async () => ({ error: new Error("boom") });
    const res = await reset({ accountId: "p1" });
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: "update_failed" });
    expect(verification()?.consumed_at).toBeNull();
  });
});

// 임시비밀번호 대신 회원이 새 비밀번호를 직접 정한다.
describe("reset-password-by-phone 새 비밀번호 직접 설정", () => {
  test.each([
    ["비밀번호가 없으면", { password: undefined }],
    ["비밀번호가 문자열이 아니면", { password: 123456 }],
    ["비밀번호에 특수문자가 없으면", { password: "Abcdef12" }],
  ])("%s 400 invalid_password 이고 DB 를 읽지 않는다", async (_name, extra) => {
    const res = await reset(extra);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "invalid_password",
      detail: "영문, 숫자, 특수문자를 모두 포함해 6자 이상 입력해 주세요.",
    });
    expect(verification()?.consumed_at).toBeNull();
    expect(db.passwordUpdates).toEqual([]);
  });

  test("고른 계정에 새 비밀번호를 정하고 전체 세션을 끊는다(잠금 행은 비밀번호 변경 트리거가 지운다)", async () => {
    db.tables.login_attempts = [
      { identifier_hash: hashParam("second@example.com") },
      { identifier_hash: hashParam("first@example.com") },
    ];
    const signOut = vi.fn(async () => ({ error: null }));
    (state.db as { auth: { admin: { signOut: unknown } } }).auth.admin.signOut =
      signOut;

    const res = await reset({
      chooseAccount: true,
      accountId: "p2",
      password: NEW_PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      found: true,
      masked_email: "se****@ex***.com",
      via: "phone",
    });
    expect(db.passwordUpdates).toEqual([{ id: "p2", password: NEW_PASSWORD }]);
    expect(state.signIn).toHaveBeenCalledWith({
      email: "second@example.com",
      password: NEW_PASSWORD,
    });
    expect(signOut).toHaveBeenCalledWith("new-access", "global");
    expect(db.tables.login_attempts).toEqual([
      { identifier_hash: hashParam("second@example.com") },
      { identifier_hash: hashParam("first@example.com") },
    ]);
    expect(verification()?.consumed_at).not.toBeNull();
  });

  test("profiles.email 을 공백 제거와 소문자로 정규화해 세션 정리 로그인에 쓴다", async () => {
    const profile = db.tables.profiles?.[0];
    if (profile) profile.email = " First@Example.COM ";

    const res = await reset({
      chooseAccount: true,
      accountId: "p1",
      password: NEW_PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(state.signIn).toHaveBeenCalledWith({
      email: "first@example.com",
      password: NEW_PASSWORD,
    });
  });

  test.each([
    ["성공하면", true, "ok"],
    ["세션 정리에 실패해도", false, "revoke_failed"],
  ])(
    "%s 계정 id 와 경로만 담은 로그 한 줄을 남긴다",
    async (_name, signInOk, outcome) => {
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
      if (!signInOk)
        state.signIn.mockResolvedValue({ data: {}, error: new Error("boom") });

      await reset({
        chooseAccount: true,
        accountId: "p2",
        password: NEW_PASSWORD,
      });

      expect(info).toHaveBeenCalledTimes(1);
      expect(info).toHaveBeenCalledWith("[reset-password-by-phone] reset", {
        profileId: "p2",
        via: "phone",
        outcome,
      });
      vi.restoreAllMocks();
    },
  );

  test("계정이 여러 개면 409 로 고르게 하고 비밀번호를 바꾸지 않는다", async () => {
    const res = await reset({ chooseAccount: true, password: NEW_PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "choose_account" });
    expect(db.passwordUpdates).toEqual([]);
    expect(state.signIn).not.toHaveBeenCalled();
    expect(verification()?.consumed_at).toBeNull();
  });

  test("세션 정리에 실패하면 500 revoke_failed 이고 비밀번호와 인증 선점은 그대로 둔다", async () => {
    db.tables.login_attempts = [
      { identifier_hash: hashParam("first@example.com") },
    ];
    state.signIn.mockResolvedValue({ data: {}, error: new Error("boom") });

    const res = await reset({
      chooseAccount: true,
      accountId: "p1",
      password: NEW_PASSWORD,
    });

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: "revoke_failed" });
    expect(db.passwordUpdates).toEqual([{ id: "p1", password: NEW_PASSWORD }]);
    expect(verification()?.consumed_at).not.toBeNull();
    expect(db.tables.login_attempts).toHaveLength(1);
  });

  test("비밀번호 갱신이 실패하면 선점한 인증을 되돌리고 세션 정리를 하지 않는다", async () => {
    (
      state.db as {
        auth: { admin: { updateUserById: () => Promise<unknown> } };
      }
    ).auth.admin.updateUserById = async () => ({ error: new Error("boom") });

    const res = await reset({ accountId: "p1", password: NEW_PASSWORD });

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: "update_failed" });
    expect(verification()?.consumed_at).toBeNull();
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("유출된 비밀번호로 거부되면 400 password_pwned 이고 선점한 인증을 되돌린다", async () => {
    (
      state.db as {
        auth: { admin: { updateUserById: () => Promise<unknown> } };
      }
    ).auth.admin.updateUserById = async () => ({
      error: { code: "weak_password", reasons: ["pwned"] },
    });

    const res = await reset({ accountId: "p1", password: NEW_PASSWORD });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "password_pwned",
      detail: PWNED_PASSWORD_MESSAGE,
    });
    expect(verification()?.consumed_at).toBeNull();
    expect(state.signIn).not.toHaveBeenCalled();
  });
});

// 관리자 계정은 휴대폰 경로로 바꾸지 않고, 번호를 같이 쓰면 이메일 재설정을 안내할 수 있게 알린다.
describe("reset-password-by-phone 관리자 계정", () => {
  const admin = {
    id: "a1",
    email: "boss@example.com",
    username: "boss",
    phone: "010-1234-5678",
    member_type: null,
    role: "admin",
  };

  test("번호를 관리자와 같이 쓰면 409 에 adminAccount 를 싣고 관리자는 목록에서 뺀다", async () => {
    db.tables.profiles?.splice(1, 1, admin);
    const res = await reset();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "choose_account",
      adminAccount: true,
      accounts: [{ accountId: "p1" }],
    });
    expect((res.body as { accounts: unknown[] }).accounts).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain("boss");
    expect(JSON.stringify(res.body)).not.toContain("bo*");
    expect(verification()?.consumed_at).toBeNull();
  });

  test("admin_members 에 있는 직원(member_type 없음, role user)도 관리자로 알린다", async () => {
    db.tables.profiles = [{ ...admin, role: "user" }];
    db.tables.admin_members = [{ profile_id: "a1", status: "active" }];
    const res = await reset();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: false, adminAccount: true });
    expect(verification()?.consumed_at).toBeNull();
  });

  test.each([
    ["member_type 없는 관리자", admin],
    ["member_type 이 있는 관리자", { ...admin, member_type: "student" }],
  ])("%s 의 accountId 를 보내도 400 이고 바꾸지 않는다", async (_n, row) => {
    db.tables.profiles?.push(row);
    const res = await reset({ accountId: "a1" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "account_not_found" });
    expect(db.passwordUpdates).toEqual([]);
    expect(verification()?.consumed_at).toBeNull();
  });

  test("학부모 번호로 걸린 관리자 계정도 바꾸지 않는다", async () => {
    db.tables.profiles = [
      {
        ...admin,
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
      },
    ];
    const res = await reset({ accountId: "a1" });
    expect(res.status).toBe(400);
    expect(db.passwordUpdates).toEqual([]);
  });

  test("학부모 번호 계정이 여럿이고 관리자도 번호를 쓰면 multiple_accounts 에도 adminAccount 를 싣는다", async () => {
    const kid = {
      phone: null,
      guardian_phone: "01012345678",
      member_type: "student",
    };
    db.tables.profiles = [
      admin,
      { ...kid, id: "k1", email: "kid1@example.com" },
      { ...kid, id: "k2", email: "kid2@example.com" },
    ];
    const res = await reset();
    expect(res.body).toMatchObject({
      code: "multiple_accounts",
      adminAccount: true,
    });
  });

  test("관리자가 번호를 쓰지 않으면 adminAccount 를 싣지 않는다", async () => {
    const res = await reset();
    expect(res.body).not.toHaveProperty("adminAccount");
  });
});

describe("reset-password-by-phone 발급 계정", () => {
  const SYNTHETIC = "wp27abcd@teacher.schoolmentor.kr";
  const issued = {
    id: "issued",
    email: SYNTHETIC,
    username: "wp27abcd",
    phone: "01012345678",
    member_type: "parent",
    role: "user",
    tenant_id: null,
  };

  beforeEach(() => {
    db.tables.issued_accounts = [{ profile_id: "issued" }];
  });

  test.each([
    ["합성 이메일 그대로인", SYNTHETIC],
    ["이메일을 직접 바꾼", "changed@example.com"],
  ])(
    "%s 발급 계정만 있으면 found false 이고 바꾸지 않는다",
    async (_n, email) => {
      db.tables.profiles = [{ ...issued, email }];

      const res = await reset();
      const chosen = await reset({ accountId: "issued" });

      expect(res.body).toMatchObject({ found: false });
      expect(chosen.body).toMatchObject({ code: "account_not_found" });
      expect(db.passwordUpdates).toEqual([]);
      expect(verification()?.consumed_at).toBeNull();
    },
  );

  test("발급 학부모를 빼고 그 번호로 가입한 기존 학생만 고를 수 있다", async () => {
    db.tables.profiles = [
      { ...issued },
      {
        id: "kid",
        email: "kid@example.com",
        username: null,
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
        role: "user",
        tenant_id: null,
      },
    ];

    const res = await reset({ chooseAccount: true });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ accounts: [{ accountId: "kid" }] });
    expect((res.body as { accounts: unknown[] }).accounts).toHaveLength(1);
  });
});

describe("reset-password-by-phone 응답 헤더", () => {
  test("응답에 Cache-Control: no-store 를 싣는다", async () => {
    const res = await reset();

    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("reset-password-by-phone 실패 응답", () => {
  test("번호가 휴대폰 형식이 아니면 400 invalid_phone", async () => {
    const res = await reset({ phone: "123" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "invalid_phone",
      detail: "휴대폰 번호 형식이 올바르지 않아요.",
    });
  });

  test("계정이 이 번호의 계정 목록에 없으면 400 account_not_found 이고 인증을 소비하지 않는다", async () => {
    const res = await reset({ accountId: "someone-else" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "account_not_found",
      detail: "선택한 계정을 찾을 수 없어요.",
    });
    expect(verification()?.consumed_at).toBeNull();
  });

  test("학부모 번호 계정이 여럿이면 409 multiple_accounts 와 가린 이메일 목록", async () => {
    db.tables.profiles = [
      {
        id: "k1",
        email: "kid1@example.com",
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
      },
      {
        id: "k2",
        email: "kid2@example.com",
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
      },
    ];
    const res = await reset();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "multiple_accounts",
      masked_emails: ["ki****@ex***.com", "ki****@ex***.com"],
    });
    expect(verification()?.consumed_at).toBeNull();
  });

  test("이 번호의 계정이 하나도 없으면 found false 이고 인증을 소비하지 않는다", async () => {
    db.tables.profiles = [];
    const res = await reset();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      found: false,
      detail: "해당 번호로 등록된 계정이 없어요.",
    });
    expect(verification()?.consumed_at).toBeNull();
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const response = await app.request("/api/reset-password-by-phone");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
