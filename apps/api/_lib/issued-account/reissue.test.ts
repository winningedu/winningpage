import { beforeEach, describe, expect, test } from "vitest";
import { verifyTempPassword } from "#api/_lib/console/teacherAccounts.js";
import { fakeAdmin, type Row } from "#api/_lib/issued-account/admin.testkit.js";
import { reissueAccount } from "#api/_lib/issued-account/reissue.js";

const actor = { userId: "admin-1", ip: "203.0.113.7" };

let admin = fakeAdmin();
beforeEach(() => {
  admin = fakeAdmin({
    profiles: [{ id: "m1", email: "someone@test.local" }],
  });
  admin.rpc.mockResolvedValue({ data: "m1", error: null });
});
const rpcArgs = () => admin.rpc.mock.calls[0]?.[1] as Row;
const reissue = (over: Row = {}) =>
  reissueAccount(admin.client, actor, { loginId: "wp27ABCD", ...over });
const email = () => admin.tables.profiles?.[0]?.email;

describe("다시 발급", () => {
  test("새 해시를 넣고 Auth 비밀번호와 이메일을 되돌린 뒤 profiles.email 을 비운다", async () => {
    const out = await reissue({ tempPassword: "Temp234!ab" });

    expect(admin.rpc).toHaveBeenCalledExactlyOnceWith(
      "fn_issued_account_reissue",
      {
        p_actor: "admin-1",
        p_ip: "203.0.113.7",
        p_login_id: "wp27ABCD",
        p_temp_hash: expect.any(String),
        p_temp_expires_at: expect.any(String),
      },
    );
    expect(admin.updateUserById).toHaveBeenCalledExactlyOnceWith("m1", {
      password: expect.stringMatching(/^.{47}$/),
      email: "wp27abcd@teacher.schoolmentor.kr",
      email_confirm: true,
    });
    expect(email()).toBeNull();
    expect(out).toEqual({
      status: "reissued",
      loginId: "wp27ABCD",
      profileId: "m1",
      tempPassword: "Temp234!ab",
      tempExpiresAt: rpcArgs().p_temp_expires_at,
    });
    expect(
      await verifyTempPassword("Temp234!ab", rpcArgs().p_temp_hash as string),
    ).toBe(true);
    // Auth 에는 임시 비밀번호를 넣지 않는다.
    expect(admin.updateUserById.mock.calls[0]?.[1]).not.toMatchObject({
      password: "Temp234!ab",
    });
  });

  test("임시 비밀번호를 주지 않으면 만든다", async () => {
    const out = await reissue();

    expect(out).toMatchObject({ status: "reissued" });
    expect((out as { tempPassword: string }).tempPassword).toHaveLength(10);
  });

  test("발급 행이 없는 아이디는 Auth 도 프로필도 바꾸지 않는다", async () => {
    admin.rpc.mockResolvedValue({ data: null, error: { code: "P0002" } });

    const out = await reissue({ loginId: "teacher1" });

    expect(out).toEqual({ status: "not_issued", loginId: "teacher1" });
    expect(admin.updateUserById).not.toHaveBeenCalled();
    expect(email()).toBe("someone@test.local");
  });

  test.each([
    [
      "DB_FAILED",
      () =>
        admin.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } }),
      0,
    ],
    ["DB_FAILED", () => admin.rpc.mockRejectedValue(new Error("timeout")), 0],
    [
      "AUTH_FAILED",
      () => admin.updateUserById.mockResolvedValue({ error: { status: 500 } }),
      1,
    ],
    [
      "AUTH_FAILED",
      () => admin.updateUserById.mockRejectedValue(new Error("timeout")),
      1,
    ],
    [
      "PROFILE_EMAIL_FAILED",
      () =>
        Object.assign(admin.errors, { "profiles.update": { message: "x" } }),
      1,
    ],
  ])("%s 는 그 단계에서 끝난다", async (code, arrange, authCalls) => {
    arrange();

    const out = await reissue();

    expect(out).toEqual({ status: "failed", loginId: "wp27ABCD", code });
    expect(admin.updateUserById).toHaveBeenCalledTimes(authCalls);
  });

  test("실패한 뒤 같은 명령을 다시 돌리면 끝까지 간다", async () => {
    admin.updateUserById.mockResolvedValueOnce({ error: { status: 500 } });

    await reissue();
    const out = await reissue();

    expect(out).toMatchObject({ status: "reissued" });
    expect(email()).toBeNull();
  });
});
