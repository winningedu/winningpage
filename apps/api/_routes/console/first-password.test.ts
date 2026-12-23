// POST /api/console/first-password 계약 검증(W2). 임시 비밀번호 상태의 계정만 쓸 수 있다.

import { firstPasswordResponseSchema } from "@winning/shared/console/first-password.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
} from "#api/_lib/console/consoleTestKit.js";
import { hashTempPassword } from "#api/_lib/console/teacherAccounts.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

vi.mock("#api/_lib/phoneCode.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/phoneCode.js")>()),
  getClientIp: () => "7.7.7.7",
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: kit.signIn } }),
}));

import { app } from "#api/_routes/app.js";

const post = (body: unknown) =>
  callRoute(
    { app, path: "/api/console/first-password" },
    { method: "POST", body },
  );

const SESSION = {
  access_token: "new-access",
  refresh_token: "new-refresh",
  expires_at: 1790000000,
};

beforeEach(async () => {
  kit.state = createKitState();
  kit.state.actor = {
    kind: "homeroom",
    tenant_id: "tenant-1",
    teacher_id: "teacher-1",
    class_ids: ["class-1"],
    proxy_session_id: null,
    must_change_password: true,
  };
  kit.signIn.mockReset();
  kit.signIn.mockResolvedValue({
    data: { user: { id: "profile-1" }, session: SESSION },
    error: null,
  });
  kit.signOut = vi.fn(async () => {
    kit.state.events.push("auth:signOut");
    return { error: null };
  });
  (kit.state.auth as Record<string, unknown>).signOut = kit.signOut;
  const hash = await hashTempPassword("Temp#1234x");
  kit.state.rows.teachers = () => ({
    login_id: "ABCD2345XY7Z9K",
    temp_password_hash: hash,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/console/first-password", () => {
  test("임시 상태 해제 rpc 에 교사와 기관을 함께 넘긴다", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_teacher_password_set = (args) => {
      calls.push(args);
      return { data: null, error: null };
    };

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(200);
    expect(calls).toEqual([
      { p_teacher_id: "teacher-1", p_tenant: "tenant-1" },
    ]);
  });

  test("임시 비밀번호 상태의 교사가 규칙에 맞는 비밀번호를 정하면 Auth 를 바꾸고 임시 상태를 지우고 감사 로그를 남긴다", async () => {
    const logs = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ session: SESSION });
    expect(firstPasswordResponseSchema.safeParse(r.body).success).toBe(true);
    expect(kit.state.auth.updateUserById).toHaveBeenCalledWith("profile-1", {
      password: "NewPass123",
    });
    expect(
      kit.state.events.filter((e) => e !== "rpc:fn_console_actor"),
    ).toEqual([
      "auth:updateUserById",
      "auth:signOut",
      "rpc:fn_teacher_password_set",
      "insert:admin_access_logs",
    ]);
    expect(kit.state.inserts[0]?.row).toMatchObject({
      action: "password_set",
      target_id: "teacher-1",
    });
    expect(JSON.stringify(kit.state.inserts)).not.toContain("NewPass123");
    for (const spy of logs) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain("NewPass123");
    }
  });

  test("비밀번호 교체가 기존 세션을 모두 끝내므로 새 비밀번호로 다시 로그인한 세션만 남기고 나머지를 로그아웃시킨다", async () => {
    await post({ password: "NewPass123" });

    expect(kit.signIn).toHaveBeenCalledWith({
      email: expect.any(String),
      password: "NewPass123",
    });
    expect(kit.signOut).toHaveBeenCalledTimes(1);
    expect(kit.signOut).toHaveBeenCalledWith(SESSION.access_token, "others");
    expect(kit.signOut).not.toHaveBeenCalledWith("token", "others");
  });

  test("새 비밀번호로 다시 로그인하지 못하면 502 이고 임시 상태를 풀지 않아 같은 요청을 다시 보낼 수 있다", async () => {
    kit.signIn.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "x" },
    });

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: "AUTH_SYNC_FAILED" });
    expect(kit.signOut).not.toHaveBeenCalled();
    expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
  });

  test("다른 세션 로그아웃에 실패하면 502 이고 임시 상태를 풀지 않아 같은 요청을 다시 보낼 수 있다", async () => {
    kit.signOut.mockResolvedValue({ error: { message: "x" } });

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: "AUTH_SYNC_FAILED" });
    expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
  });

  test.each([
    ["8자 미만", "Ab1xyz", "PASSWORD_TOO_SHORT"],
    ["숫자 없음", "Abcdefghij", "PASSWORD_NO_DIGIT"],
    ["영문자 없음", "1234567890", "PASSWORD_NO_LETTER"],
    ["임시 비밀번호와 같음", "Temp#1234x", "PASSWORD_SAME_AS_TEMP"],
  ])(
    "%s 이면 400 %s 이고 Auth 와 DB 를 바꾸지 않는다",
    async (_label, password, code) => {
      const r = await post({ password });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code });
      expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
      expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
    },
  );

  test("비밀번호가 없거나 문자열이 아니면 400 VALIDATION_FAILED", async () => {
    const missing = await post({});
    const wrongType = await post({ password: 12345678 });

    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(wrongType.status).toBe(400);
  });

  test("임시 비밀번호 상태가 아닌 교사는 409 NOT_REQUIRED", async () => {
    kit.state.actor = { ...kit.state.actor, must_change_password: false };

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "NOT_REQUIRED" });
    expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
  });

  test("본사 대행(교사 아님)은 403 FORBIDDEN", async () => {
    kit.state.actor = {
      ...kit.state.actor,
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "session-1",
      must_change_password: false,
    };

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
  });

  test("Auth 교체가 실패하면 502 이고 DB 임시 상태는 그대로다", async () => {
    kit.state.auth.updateUserById.mockResolvedValue({
      data: null,
      error: { status: 500 },
    });

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(502);
    expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
    expect(kit.state.inserts).toHaveLength(0);
  });

  test("유출된 비밀번호면 400 PASSWORD_PWNED 이고 이후 단계를 실행하지 않는다", async () => {
    kit.state.auth.updateUserById.mockResolvedValue({
      data: null,
      error: { code: "weak_password", reasons: ["pwned"] },
    });

    const r = await post({ password: "NewPass123" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "PASSWORD_PWNED",
      detail: "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.",
    });
    expect(kit.signOut).not.toHaveBeenCalled();
    expect(kit.state.events).not.toContain("rpc:fn_teacher_password_set");
    expect(kit.state.inserts).toHaveLength(0);
  });
});
