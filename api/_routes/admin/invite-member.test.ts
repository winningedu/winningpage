// 관리자 초대 계약 검증. 최고 관리자 전용 메뉴(adminMembers)이고 오류는 problem 모양이다.
// 계정은 auth.users 에서 확인된 이메일로만 찾고, 회원이 고칠 수 있던 profiles.email 복사본은 보지 않는다.

import {
  inviteResultSchema,
  needsConfirmExtraSchema,
} from "@winning/shared/invite-member/contract.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";

// 감사 행을 확인하려고 vitest.setup.ts 의 no-op 대체를 끈다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/invite-member" };
const ZONE = "America/Chicago";
const call = (
  body: unknown,
  method = "POST",
  headers: Record<string, string> = { "x-time-zone": ZONE },
) => callRoute(route, { method, body, headers });

const INVITED = "target@b.co";
const BODY = {
  email: INVITED,
  name: "새 관리자",
  roleId: "role-1",
  reason: "신규 담당자",
};
const auditRows = () =>
  kit.state.inserts
    .filter((i) => i.table === "admin_access_logs")
    .map((i) => i.row as Record<string, unknown>);
const HQ = { id: "hq-1", role: "admin" };

function superAdmin(isSuper: boolean) {
  kit.state.rpc.fn_is_super_admin = () => ({ data: isSuper, error: null });
}

// profiles.email 이 초대 주소와 같지만 auth 이메일은 다른 행(예전 직접 쓰기로 남은 복사본).
const STALE_COPY = {
  id: "stale-1",
  email: INVITED,
  member_type: "student",
  name: "다른 사람",
};
// auth 이메일이 초대 주소인 실제 계정. profiles.email 은 옛 값이다.
const REAL = {
  id: "real-1",
  email: "old@b.co",
  member_type: null,
  name: "진짜 주인",
};

let invite: ReturnType<typeof vi.fn>;

function authUser(emailConfirmedAt: string | null) {
  kit.state.rpc.fn_auth_user_id_by_email = ({ p_email }) => ({
    data: p_email === INVITED ? REAL.id : null,
    error: null,
  });
  kit.state.auth.getUserById.mockImplementation(async (id: string) => ({
    data: {
      user:
        id === REAL.id
          ? { id, email: INVITED, email_confirmed_at: emailConfirmedAt }
          : null,
    },
    error: null,
  }));
}

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "hq-1", email: "hq@t.local" };
  kit.state.rows.profiles = (f) =>
    matchRows([HQ, STALE_COPY, REAL], f)[0] ?? null;
  kit.state.rows.admin_members = (f) =>
    matchRows([{ profile_id: REAL.id, status: "active" }], f)[0] ?? null;
  superAdmin(true);
  invite = vi.fn(async () => ({
    data: { user: { id: "new-1", email: INVITED } },
    error: null,
  }));
  (kit.state.auth as Record<string, unknown>).inviteUserByEmail = invite;
});

describe("admin/invite-member 기존 계정 찾기", () => {
  test("auth 이메일이 확인된 계정을 고르고 profiles.email 복사본은 고르지 않는다", async () => {
    authUser("2026-11-01T00:00:00Z");

    const r = await call(BODY);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      status: 409,
      code: "ALREADY_ACTIVE_ADMIN",
      detail: "이미 활성 상태인 관리자입니다.",
    });
    expect(invite).not.toHaveBeenCalled();
  });

  test("profiles.email 만 초대 주소와 같고 auth 이메일이 다른 계정은 고르지 않는다", async () => {
    // 초대 주소를 auth 이메일로 가진 계정이 없다. STALE_COPY 의 profiles.email 만 같다.
    kit.state.rpc.fn_auth_user_id_by_email = () => ({
      data: null,
      error: null,
    });

    const r = await call(BODY);

    expect(r.status).toBe(200);
    expect(invite).toHaveBeenCalledWith(INVITED, expect.anything());
    expect(kit.state.upserts.map((u) => u.row.profile_id)).not.toContain(
      STALE_COPY.id,
    );
  });

  test("이메일 확인 전인 auth 계정은 고르지 않는다", async () => {
    authUser(null);

    const r = await call(BODY);

    expect(r.status).toBe(200);
    expect(invite).toHaveBeenCalledWith(INVITED, expect.anything());
    expect(kit.state.upserts.map((u) => u.row.profile_id)).not.toContain(
      REAL.id,
    );
  });
});

describe("admin/invite-member 실패 응답 detail", () => {
  const RAW = "secret_relation 홍길동 010-1234-5678";

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.rpc.fn_auth_user_id_by_email = () => ({
      data: null,
      error: null,
    });
  });

  test("초대 메일 발송이 실패해도 detail 에 Supabase 원문을 싣지 않는다", async () => {
    invite.mockResolvedValue({ data: { user: null }, error: { message: RAW } });

    const r = await call(BODY);

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("홍길동");
    expect(r.body).toMatchObject({
      status: 500,
      code: "INTERNAL_ERROR",
      detail: "초대 메일 발송에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(console.error).toHaveBeenCalled();
  });

  test("프로필 생성이 실패해도 detail 에 DB 원문을 싣지 않는다", async () => {
    kit.state.insertErrors.profiles = { message: RAW };

    const r = await call(BODY);

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("홍길동");
    expect(r.body).toMatchObject({
      code: "INTERNAL_ERROR",
      detail: "프로필 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    });
  });

  test("관리자 등록이 실패해도 detail 에 DB 원문을 싣지 않는다", async () => {
    kit.state.insertErrors.admin_members = { message: RAW };

    const r = await call(BODY);

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("홍길동");
    expect(r.body).toMatchObject({
      code: "INTERNAL_ERROR",
      detail: "관리자 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    });
  });
});
describe("admin/invite-member 권한과 입력", () => {
  beforeEach(() => {
    kit.state.rpc.fn_auth_user_id_by_email = () => ({
      data: null,
      error: null,
    });
  });

  const writes = () =>
    kit.state.events.filter(
      (e) =>
        /^(upsert|insert|update):/.test(e) && e !== "insert:admin_access_logs",
    );

  test("최고 관리자가 아니면 403 이고 초대하지 않는다", async () => {
    superAdmin(false);

    const r = await call(BODY);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(invite).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  test("QA 관리자는 403 QA_ACCOUNT_READ_ONLY 이고 초대하지 않는다", async () => {
    kit.state.rows.qa_accounts = () => ({ profile_id: "hq-1" });

    const r = await call(BODY);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "QA_ACCOUNT_READ_ONLY" });
    expect(invite).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  test.each([
    [
      "이메일 형식",
      { ...BODY, email: "abc" },
      "email",
      "이메일을 확인해 주세요.",
    ],
    [
      "이메일 없음",
      { name: "a", roleId: "r", reason: "r" },
      "email",
      "이메일을 확인해 주세요.",
    ],
    ["이름 공백", { ...BODY, name: "  " }, "name", "이름을 입력해 주세요."],
    [
      "권한 묶음 공백",
      { ...BODY, roleId: " " },
      "roleId",
      "권한 묶음을 선택해 주세요.",
    ],
  ])(
    "%s 오류는 옛 문구의 400 VALIDATION_FAILED 이다",
    async (_label, body, path, message) => {
      const r = await call(body);

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({
        code: "VALIDATION_FAILED",
        errors: [{ path, message }],
      });
      expect(invite).not.toHaveBeenCalled();
      expect(writes()).toEqual([]);
    },
  );

  test("POST 이외의 메서드는 405 이고 Allow 가 POST 다", async () => {
    const r = await call(undefined, "GET");

    expect(r.status).toBe(405);
    expect(r.body).toMatchObject({ code: "METHOD_NOT_ALLOWED" });
    expect(r.headers.allow).toBe("POST");
    expect(invite).not.toHaveBeenCalled();
  });

  test("모르는 키는 400 이다", async () => {
    const r = await call({ ...BODY, invitedBy: "x" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(invite).not.toHaveBeenCalled();
  });

  test("새 계정은 메일을 보내고 ok 없는 응답을 준다. 이메일은 소문자로, invited_by 는 호출한 관리자", async () => {
    const r = await call({
      ...BODY,
      email: "  Target@B.co ",
      department: " 운영팀 ",
    });

    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).toEqual({
      profileId: "new-1",
      resent: false,
      emailed: true,
    });
    expect(inviteResultSchema.safeParse(r.body).success).toBe(true);
    expect(invite).toHaveBeenCalledWith(INVITED, expect.anything());
    const member = kit.state.upserts.find((u) => u.table === "admin_members");
    expect(member?.onConflict).toBe("profile_id");
    expect(member?.row).toMatchObject({
      profile_id: "new-1",
      role_id: "role-1",
      department: "운영팀",
      status: "invited",
      invited_by: "hq-1",
    });
  });

  test("새 프로필 행은 초대한 관리자의 브라우저 시간대를 담고, 있는 행의 시간대는 덮지 않는다 (CPN-03#3.7)", async () => {
    const r = await call(BODY);

    expect(r.status).toBe(200);
    const insert = kit.state.upserts.find((u) => u.table === "profiles");
    expect(insert?.ignoreDuplicates).toBe(true);
    expect(insert?.row).toEqual({
      id: "new-1",
      email: INVITED,
      name: "새 관리자",
      role: "user",
      time_zone: ZONE,
    });
    expect(
      kit.state.updates.find((u) => u.table === "profiles")?.values,
    ).toEqual({ email: INVITED, name: "새 관리자", role: "user" });
  });

  test.each([
    ["없으면", {}, "TIME_ZONE_REQUIRED"],
    ["틀리면", { "x-time-zone": "Mars/Base" }, "INVALID_TIME_ZONE"],
  ])(
    "시간대 헤더가 %s 400 이고 초대 메일도 보내지 않는다 (CPN-03#3.7)",
    async (_label, headers, code) => {
      const r = await call(BODY, "POST", headers);

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code });
      expect(invite).not.toHaveBeenCalled();
      expect(writes()).toEqual([]);
    },
  );

  describe("서비스 회원 계정", () => {
    beforeEach(() => {
      authUser("2026-11-01T00:00:00Z");
      kit.state.rows.profiles = (f) =>
        matchRows([HQ, { ...REAL, member_type: "student" }], f)[0] ?? null;
      kit.state.rows.admin_members = () => null;
    });

    test("확인 없이는 409 NEEDS_CONFIRM 이고 회원 유형과 이름을 알려 준다", async () => {
      const r = await call(BODY);

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({
        code: "NEEDS_CONFIRM",
        detail:
          "이 이메일은 이미 서비스 회원(student)으로 가입돼 있습니다. 그 계정을 관리자로 올리시겠습니까?",
        existingMemberType: "student",
        existingName: REAL.name,
      });
      expect(needsConfirmExtraSchema.safeParse(r.body).success).toBe(true);
      expect(writes()).toEqual([]);
    });

    test("confirmExisting 이면 메일 없이 관리자로 올린다", async () => {
      const r = await call({
        ...BODY,
        confirmExisting: true,
      });

      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        profileId: REAL.id,
        resent: false,
        emailed: false,
      });
      expect(invite).not.toHaveBeenCalled();
      expect(kit.state.upserts.map((u) => u.table)).toEqual(["admin_members"]);
    });
  });
});

describe("admin/invite-member 접근 기록", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  /** auth 이메일이 초대 주소인 계정이 이미 초대 상태의 관리자다. */
  function invitedMember() {
    authUser("2026-11-01T00:00:00Z");
    kit.state.rows.admin_members = (f) =>
      f.profile_id === REAL.id
        ? { role_id: "role-0", department: "운영팀", status: "invited" }
        : null;
  }

  const writtenTables = () => kit.state.upserts.map((u) => u.table);

  test.each([
    ["reason 없음", undefined],
    ["reason 공백", " "],
  ])("%s 는 400 이고 초대하지 않는다", async (_label, reason) => {
    const r = await call({ ...BODY, reason });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ errors: [{ path: "reason" }] });
    expect(invite).not.toHaveBeenCalled();
    expect(writtenTables()).toEqual([]);
  });

  test("본문의 target_id 는 400 이고 기록 대상으로 쓰지 않는다", async () => {
    const r = await call({ ...BODY, target_id: HQ.id });

    expect(r.status).toBe(400);
    expect(auditRows()[0]?.target_id).toBeNull();
  });

  test("새 계정은 서버가 정한 대상 id, 초대 응답의 이메일, 넣은 이름, 저장한 값, 사유를 남기고 before 는 없다", async () => {
    kit.state.rpc.fn_auth_user_id_by_email = () => ({
      data: null,
      error: null,
    });

    await call({ ...BODY, department: "운영팀" });

    expect(auditRows()).toEqual([
      expect.objectContaining({
        profile_id: "hq-1",
        actor_email: "hq@t.local",
        action: "create",
        resource_key: "adminMembers",
        target_id: "new-1",
        reason: "신규 담당자",
        meta: expect.objectContaining({
          target: { email: INVITED, name: "새 관리자" },
          after: {
            roleId: "role-1",
            department: "운영팀",
            confirmExisting: false,
          },
        }),
      }),
    ]);
    expect(auditRows()[0]?.meta).not.toHaveProperty("before");
  });

  test("이미 있는 관리자 행은 덮기 전 값을 before 로 남기고 이름은 계정의 이름이다", async () => {
    invitedMember();

    await call({ ...BODY, confirmExisting: true });

    expect(kit.state.auth.getUserById).toHaveBeenCalledTimes(1);
    expect(auditRows()[0]).toMatchObject({
      target_id: REAL.id,
      meta: {
        target: { email: INVITED, name: REAL.name },
        before: {
          roleId: "role-0",
          department: "운영팀",
          status: "invited",
        },
        after: { roleId: "role-1", department: null, confirmExisting: true },
      },
    });
  });

  test("이미 활성 관리자라 거절해도 대상, before, 사유를 남긴다", async () => {
    authUser("2026-11-01T00:00:00Z");
    kit.state.rows.admin_members = () => ({
      role_id: "role-0",
      department: null,
      status: "active",
    });

    await call(BODY);

    expect(auditRows()[0]).toMatchObject({
      target_id: REAL.id,
      reason: "신규 담당자",
      meta: { status: 409, before: { status: "active" } },
    });
    expect(auditRows()[0]?.meta).not.toHaveProperty("after");
  });

  test("관리자 등록이 실패해도 before 는 남는다", async () => {
    invitedMember();
    kit.state.insertErrors.admin_members = { message: "boom" };

    await call({ ...BODY, confirmExisting: true });

    expect(auditRows()[0]).toMatchObject({
      meta: { status: 500, before: { roleId: "role-0" } },
    });
    expect(auditRows()[0]?.meta).not.toHaveProperty("after");
  });

  test.each([
    ["덮기 전 행", "admin_members"],
    ["대상 계정", "auth"],
  ])("%s 을 읽지 못하면 500 이고 쓰지 않는다", async (_label, target) => {
    invitedMember();
    if (target === "admin_members") {
      kit.state.selectErrors.admin_members = { message: "boom" };
    } else {
      kit.state.auth.getUserById.mockResolvedValue({
        data: { user: null },
        error: { message: "boom" },
      });
    }

    const r = await call({ ...BODY, confirmExisting: true });

    expect(r.status).toBe(500);
    expect(writtenTables()).toEqual([]);
  });
});
