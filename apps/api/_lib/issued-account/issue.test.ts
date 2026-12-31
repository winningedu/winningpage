import { beforeEach, describe, expect, test, vi } from "vitest";
import { verifyTempPassword } from "#api/_lib/console/teacherAccounts.js";
import { fakeAdmin, type Row } from "#api/_lib/issued-account/admin.testkit.js";
import { issueAccount } from "#api/_lib/issued-account/issue.js";

// 이름과 번호는 지어낸 값이다.
const actor = { userId: "admin-1", ip: "203.0.113.7" };
const person = (over: Row = {}) => ({
  key: "s1",
  yearDigits: "27",
  role: "student" as const,
  name: "시험학생",
  phone: "010-0000-1001" as string | null,
  guardianPhone: "010-0000-2001" as string | null,
  schoolName: "시험학교" as string | null,
  birthDate: null as string | null,
  timeZone: "Asia/Kathmandu",
  ...over,
});
const credential = { loginId: "wp27ABCD", tempPassword: "Temp234!ab" };

let admin = fakeAdmin();
beforeEach(() => {
  admin = fakeAdmin();
  vi.restoreAllMocks();
});
const rpcArgs = (i = 0) => admin.rpc.mock.calls[i]?.[1] as Row;

describe("한 사람 발급", () => {
  test("비밀번호 없는 Auth 계정을 만들고 DB 함수를 부른 뒤 아이디와 임시 비밀번호를 한 번 돌려준다", async () => {
    const out = await issueAccount(admin.client, actor, person({ credential }));

    expect(admin.createUser).toHaveBeenCalledExactlyOnceWith({
      email: "wp27abcd@teacher.schoolmentor.kr",
      email_confirm: true,
      user_metadata: {
        name: "시험학생",
        full_name: "시험학생",
        member_type: "student",
      },
    });
    expect(admin.rpc).toHaveBeenCalledExactlyOnceWith("fn_issue_account", {
      p_actor: "admin-1",
      p_ip: "203.0.113.7",
      p_profile_id: "auth-1",
      p_login_id: "wp27ABCD",
      p_member_type: "student",
      p_name: "시험학생",
      p_phone: "01000001001",
      p_guardian_phone: null,
      p_school_name: "시험학교",
      p_birth_date: null,
      p_time_zone: "Asia/Kathmandu",
      p_temp_hash: expect.any(String),
      p_temp_expires_at: expect.any(String),
    });
    expect(out).toEqual({
      status: "issued",
      key: "s1",
      profileId: "auth-1",
      loginId: "wp27ABCD",
      tempPassword: "Temp234!ab",
      tempExpiresAt: rpcArgs().p_temp_expires_at,
    });
    expect(
      await verifyTempPassword("Temp234!ab", rpcArgs().p_temp_hash as string),
    ).toBe(true);
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  test.each([
    ["본인 번호가 없으면", null],
    ["본인 번호가 학부모 번호와 같으면", "01000002001"],
  ])("학생 %s phone 을 비우고 guardian_phone 에 둔다", async (_c, phone) => {
    await issueAccount(admin.client, actor, person({ phone }));

    expect(rpcArgs()).toMatchObject({
      p_phone: null,
      p_guardian_phone: "01000002001",
    });
  });

  test("아이디를 주지 않으면 만든다", async () => {
    const out = await issueAccount(admin.client, actor, person());

    expect(out).toMatchObject({ status: "issued" });
    expect(rpcArgs().p_login_id).toMatch(/^wp27[A-HJ-NP-Z]{4}$/);
  });

  test.each([
    ["이름 없음", { name: " " }],
    ["학생의 번호가 하나도 없음", { phone: null, guardianPhone: null }],
    ["학부모의 본인 번호 없음", { role: "parent", phone: null }],
    ["번호 형식", { phone: "1234" }],
    ["학년도", { yearDigits: "2027" }],
    ["아이디 모양", { credential: { ...credential, loginId: "teacher1" } }],
  ])("%s 이면 아무것도 만들지 않는다", async (_c, over) => {
    const out = await issueAccount(admin.client, actor, person(over));

    expect(out).toEqual({ status: "failed", key: "s1", code: "INVALID_INPUT" });
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  test("Auth 에 이미 있는 주소면 그 계정은 두고 새 아이디로 만든다", async () => {
    admin.createUser.mockResolvedValueOnce({
      data: { user: null },
      error: { code: "email_exists" },
    });

    const out = await issueAccount(admin.client, actor, person({ credential }));

    expect(out).toMatchObject({ status: "issued" });
    const used = rpcArgs().p_login_id as string;
    expect(used).not.toBe("wp27ABCD");
    expect(out).toMatchObject({ loginId: used, tempPassword: "Temp234!ab" });
    expect(admin.deleteUser).not.toHaveBeenCalled();
    expect(admin.updateUserById).not.toHaveBeenCalled();
  });

  test("계속 겹치면 ID_TAKEN 이다", async () => {
    admin.createUser.mockResolvedValue({
      data: { user: null },
      error: { code: "email_exists" },
    });

    const out = await issueAccount(admin.client, actor, person());

    expect(out).toMatchObject({ status: "failed", code: "ID_TAKEN" });
    expect(admin.createUser).toHaveBeenCalledTimes(5);
  });

  test.each([
    ["거절", async () => ({ data: { user: null }, error: { status: 422 } })],
    [
      "예외",
      async () => {
        throw new Error("timeout");
      },
    ],
  ])("Auth 생성 %s 는 AUTH_FAILED 다", async (_c, answer) => {
    admin.createUser.mockImplementationOnce(answer);

    const out = await issueAccount(admin.client, actor, person());

    expect(out).toEqual({ status: "failed", key: "s1", code: "AUTH_FAILED" });
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  test.each([
    ["WC199", "issued_account_duplicate_member", "ALREADY_MEMBER"],
    ["23505", "profiles_tenant_phone_unique_idx", "PHONE_TAKEN"],
    ["23505", "issued_account_profile_in_use", "DB_REFUSED"],
    ["23514", "profiles_time_zone_valid", "DB_REFUSED"],
    ["22023", "issued_account_member_type", "DB_REFUSED"],
  ])(
    "DB 가 %s(%s) 로 거절하면 방금 만든 계정만 지운다",
    async (code, message, reason) => {
      admin.rpc.mockResolvedValueOnce({ data: null, error: { code, message } });

      const out = await issueAccount(admin.client, actor, person());

      expect(out).toEqual({ status: "failed", key: "s1", code: reason });
      expect(admin.deleteUser).toHaveBeenCalledExactlyOnceWith("auth-1");
    },
  );

  test("아이디가 다른 회원의 것이면 지우고 새 아이디로 다시 한다", async () => {
    admin.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "23505", message: "profiles_username_unique_idx" },
    });

    const out = await issueAccount(admin.client, actor, person({ credential }));

    expect(out).toMatchObject({ status: "issued", profileId: "auth-2" });
    expect(admin.deleteUser).toHaveBeenCalledExactlyOnceWith("auth-1");
    expect(rpcArgs(1).p_login_id).not.toBe("wp27ABCD");
  });

  const noAnswer = {
    data: null,
    error: { code: "", message: "TypeError: fetch failed" },
  };

  test("답이 없지만 발급 행이 있으면 발급된 것이고 지우지 않는다", async () => {
    admin.tables.issued_accounts = [{ profile_id: "auth-1" }];
    admin.rpc.mockResolvedValueOnce(noAnswer);

    const out = await issueAccount(admin.client, actor, person({ credential }));

    expect(out).toMatchObject({ status: "issued", profileId: "auth-1" });
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  test("답이 없고 발급 행도 없으면 계정을 지운다", async () => {
    admin.rpc.mockRejectedValueOnce(new Error("socket hang up"));

    const out = await issueAccount(admin.client, actor, person());

    expect(out).toEqual({ status: "failed", key: "s1", code: "DB_FAILED" });
    expect(admin.deleteUser).toHaveBeenCalledExactlyOnceWith("auth-1");
  });

  test("답이 없고 읽지도 못하면 지우지 않고 unknown 으로 아이디와 임시 비밀번호를 넘긴다", async () => {
    admin.rpc.mockResolvedValueOnce(noAnswer);
    admin.errors["issued_accounts.select"] = { message: "down" };

    const out = await issueAccount(admin.client, actor, person({ credential }));

    expect(out).toMatchObject({
      status: "unknown",
      profileId: "auth-1",
      ...credential,
    });
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  test("지우기에 실패해도 로그에는 프로필 id 만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    admin.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "WC199", message: "issued_account_duplicate_member" },
    });
    admin.deleteUser.mockResolvedValueOnce({ error: { message: "x" } });

    const out = await issueAccount(admin.client, actor, person());

    expect(out).toMatchObject({ code: "ALREADY_MEMBER" });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "[issued-account] auth user not deleted",
      { profileId: "auth-1" },
    );
  });
});
