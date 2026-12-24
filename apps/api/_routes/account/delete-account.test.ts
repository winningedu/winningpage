// POST /api/delete-account: 회원 탈퇴. 익명화 분기의 실동작(auth email 교체, metadata 파기, ban, 재가입 재개)은 로컬 스택 QA로 확인한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

const storage = vi.hoisted(() => ({
  removed: [] as { bucket: string; paths: string[] }[],
  error: null as { message: string } | null,
}));

const kakao = vi.hoisted(() => ({ unlink: vi.fn() }));
vi.mock("#api/_lib/auth/kakao/client.js", () => ({
  unlinkKakaoUserBestEffort: kakao.unlink,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createFakeAdmin(kit.state),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          storage.removed.push({ bucket, paths });
          return { data: null, error: storage.error };
        },
      }),
    },
  }),
}));

const kakaoAudit = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/auth/kakao/audit.js", () => ({
  auditKakaoLink: kakaoAudit,
  hashKakaoId: () => "hashed",
}));
beforeEach(() => {
  kakaoAudit.mockClear();
});

import { createRootApp } from "#api/_lib/hono/root.js";
import {
  buildAnonymizedEmail,
  deleteAccount,
} from "#api/_routes/account/delete-account.js";

const app = createRootApp().route("/api/delete-account", deleteAccount);

const withdraw = async (headers: Record<string, string> = AUTH) =>
  app.request("/api/delete-account", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ reason: "더 이상 서비스가 필요하지 않아서" }),
  });

const AUTH = { authorization: "Bearer token" };

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "student-1", email: "s@example.com" };
  kit.state.rpc.fn_delete_account = () => ({ data: "deleted", error: null });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  storage.removed.length = 0;
  storage.error = null;
});
afterEach(() => vi.restoreAllMocks());

describe("buildAnonymizedEmail", () => {
  test("userId를 로컬 파트에 넣어 계정끼리 충돌하지 않는다", () => {
    expect(buildAnonymizedEmail("98af95da-47bf-4cee-8a2e-7d70d07fb1c9")).toBe(
      "deleted-98af95da-47bf-4cee-8a2e-7d70d07fb1c9@removed.invalid",
    );
  });

  test("도메인은 예약 TLD(.invalid)라 실제 수신자와 충돌하지 않는다", () => {
    expect(buildAnonymizedEmail("abc").endsWith("@removed.invalid")).toBe(true);
  });

  test("서로 다른 userId는 서로 다른 주소가 된다", () => {
    expect(buildAnonymizedEmail("a")).not.toBe(buildAnonymizedEmail("b"));
  });
});

describe("POST /api/delete-account: 인증", () => {
  test("토큰이 없으면 401 not_authenticated 이고 아무것도 지우지 않는다", async () => {
    const res = await withdraw({});

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      status: 401,
      detail: "로그인이 필요합니다.",
      code: "not_authenticated",
    });
    expect(kit.state.events).toEqual([]);
  });

  test("토큰이 무효면 401 이고 만료 문구를 쓴다", async () => {
    kit.state.user = null;

    const res = await withdraw();

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      detail: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
      code: "not_authenticated",
    });
    expect(kit.state.events).toEqual([]);
  });

  test("POST 가 아니면 405 이다", async () => {
    const res = await app.request("/api/delete-account", { headers: AUTH });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});

describe("POST /api/delete-account: 탈퇴", () => {
  test.each([
    ["교착(40P01)이면 한 번 더 부른다", ["40P01", null], 200, 2],
    ["교착이 이어지면 두 번에서 멈춘다", ["40P01", "40P01", null], 500, 2],
    ["다른 오류는 다시 부르지 않는다", ["XX000", null], 500, 1],
  ])("fn_delete_account: %s", async (_label, codes, status, count) => {
    let calls = 0;
    kit.state.rpc.fn_delete_account = () => {
      const code = codes[calls++];
      return code
        ? { data: null, error: { code } }
        : { data: "deleted", error: null };
    };

    const res = await withdraw();

    expect(res.status).toBe(status);
    expect(calls).toBe(count);
  });

  test("토큰의 사용자만 대상이다(바디의 사유는 대상이 아니다)", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_delete_account = (args) => {
      calls.push(args);
      return { data: "deleted", error: null };
    };

    const res = await withdraw();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: "deleted" });
    expect(calls).toEqual([{ p_user_id: "student-1" }]);
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("student-1");
  });

  test("fn_delete_account 가 실패하면 500 unknown 이고 auth 는 건드리지 않는다", async () => {
    kit.state.rpc.fn_delete_account = () => ({
      data: null,
      error: { message: "boom" },
    });

    const res = await withdraw();

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({
      detail: "탈퇴 처리 중 오류가 발생했습니다.",
      code: "unknown",
    });
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });

  test("auth 삭제가 실패하면 재시도 문구의 500 이다", async () => {
    kit.state.auth.deleteUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "auth down" },
    });

    const res = await withdraw();

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({
      detail: "탈퇴 처리 중 오류가 발생했습니다. 다시 시도해 주세요.",
      code: "unknown",
    });
  });
});

// 감사 설계 v9 D(AUD-D): 권한이 살아 있는 관리자 계정은 탈퇴하면 admin_members 가 기록 없이 지워지므로 정지 뒤에 탈퇴한다.
describe("POST /api/delete-account: 관리자 계정", () => {
  function adminStatus(status: string) {
    kit.state.rows.admin_members = (f) =>
      f.profile_id === "student-1" ? { status } : null;
  }

  test.each(["active", "invited"])(
    "%s 관리자는 409 이고 아무것도 지우지 않는다",
    async (status) => {
      adminStatus(status);

      const res = await withdraw();

      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        detail: "관리자 계정은 탈퇴 전에 최고 관리자에게 정지를 요청해 주세요.",
        code: "admin_account",
      });
      expect(kit.state.events).not.toContain("rpc:fn_delete_account");
      expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
      expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
    },
  );

  test("관리자 조회가 실패하면 500 unknown 이고 아무것도 지우지 않는다", async () => {
    kit.state.selectErrors.admin_members = { message: "boom" };

    const res = await withdraw();

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: "unknown" });
    expect(kit.state.events).not.toContain("rpc:fn_delete_account");
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });

  test.each(["suspended", null])(
    "관리자 상태가 %s 이면 탈퇴한다",
    async (status) => {
      if (status) adminStatus(status);

      const res = await withdraw();

      expect(res.status).toBe(200);
      expect(kit.state.events).toContain("rpc:fn_delete_account");
    },
  );
});

// 사 #112: 탈퇴한 학생은 교사 화면 통계에서 빠져야 한다. 교사 화면은 student_enrollments 를 읽는다.
// 프로필을 지우는 탈퇴는 외래키 cascade 로 학적이 같이 사라지고, 익명화로 남는 탈퇴는 학적을 직접 지운다.
describe("POST /api/delete-account: 학적 정리(사 #112)", () => {
  async function run(mode: "deleted" | "anonymized") {
    kit.state.rpc.fn_delete_account = () => ({ data: mode, error: null });
    return withdraw();
  }

  test("익명화로 남는 탈퇴는 그 학생의 학적, 변경 신청, 교사 메모, 특이학생, 상담 상태를 지운다", async () => {
    const res = await run("anonymized");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: "anonymized" });
    expect(kit.state.deletes).toEqual(
      [
        "student_enrollments",
        "enrollment_changes",
        "teacher_memos",
        "student_flags",
        "counsel_statuses",
      ].map((table) => ({ table, filters: { student_id: "student-1" } })),
    );
    expect(kit.state.auth.updateUserById).toHaveBeenCalledWith(
      "student-1",
      expect.objectContaining({
        email: "deleted-student-1@removed.invalid",
      }),
    );
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });

  test("프로필까지 지우는 탈퇴는 cascade 가 학적을 지우므로 따로 지우지 않는다", async () => {
    const res = await run("deleted");

    expect(res.status).toBe(200);
    expect(kit.state.deletes).toEqual([]);
  });

  test("학적 정리가 실패하면 500 이고 auth 를 건드리지 않는다", async () => {
    kit.state.deleteErrors.teacher_memos = { message: "boom" };

    const res = await run("anonymized");

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({
      detail: "탈퇴 처리 중 오류가 발생했습니다. 다시 시도해 주세요.",
      code: "unknown",
    });
    expect(kit.state.auth.updateUserById).not.toHaveBeenCalled();
  });
});

// 카카오 로그인 결정 21: 탈퇴하면 연결 행을 지우고 카카오 쪽 연결도 끊는다. 카카오 때문에 탈퇴가 실패하지 않고 알림톡도 없다.
describe("POST /api/delete-account: 카카오 연결 정리", () => {
  beforeEach(() => {
    kakao.unlink.mockReset();
    kakao.unlink.mockImplementation(async () => {
      kit.state.events.push("kakao:unlink");
    });
    kit.state.rows.kakao_links = (f) =>
      f.user_id === "student-1" ? { kakao_id: 77 } : null;
  });

  test.each([
    ["deleted", "auth:deleteUser"],
    ["anonymized", "auth:updateUserById"],
  ])(
    "%s: 연결 행을 지우고 카카오 끊기를 auth 처리 전에 한다",
    async (mode, authStep) => {
      kit.state.rpc.fn_delete_account = () => ({ data: mode, error: null });

      const res = await withdraw();

      expect(res.status).toBe(200);
      expect(kit.state.deletes).toContainEqual({
        table: "kakao_links",
        filters: { user_id: "student-1" },
      });
      expect(kakao.unlink).toHaveBeenCalledWith(77, "[delete-account]");
      const order = kit.state.events.filter((e) =>
        ["delete:kakao_links", "kakao:unlink", authStep].includes(e),
      );
      expect(order).toEqual(["delete:kakao_links", "kakao:unlink", authStep]);
    },
  );

  test.each([
    [true, "unlinked"],
    [false, "unlinked_local_only"],
  ])(
    "카카오 끊기가 %s 이면 감사 로그 outcome %s(source withdraw)",
    async (kakaoSide, outcome) => {
      kit.state.rpc.fn_delete_account = () => ({
        data: "deleted",
        error: null,
      });
      kakao.unlink.mockResolvedValue(kakaoSide);
      expect((await withdraw()).status).toBe(200);
      expect(kakaoAudit).toHaveBeenCalledTimes(1);
      expect(kakaoAudit).toHaveBeenCalledWith({
        event: "unlink",
        source: "withdraw",
        userId: "student-1",
        kakaoId: 77,
        outcome,
      });
    },
  );

  test("연결이 없으면 지우지도 끊지도 않는다", async () => {
    kit.state.rows.kakao_links = () => null;
    const res = await withdraw();
    expect(res.status).toBe(200);
    expect(kakao.unlink).not.toHaveBeenCalled();
    expect(kit.state.deletes.filter((d) => d.table === "kakao_links")).toEqual(
      [],
    );
  });

  test("연결을 읽거나 지우지 못해도 탈퇴는 끝난다", async () => {
    kit.state.rows.kakao_links = () => {
      throw new Error("db down");
    };
    expect((await withdraw()).status).toBe(200);

    kit.state.rows.kakao_links = () => ({ kakao_id: 77 });
    kit.state.deleteErrors.kakao_links = { message: "boom" };
    expect((await withdraw()).status).toBe(200);
    expect(kit.state.auth.deleteUser).toHaveBeenCalled();
  });
});

describe("POST /api/delete-account: 프리미엄 자료 파일", () => {
  beforeEach(() => {
    // fn_delete_account 가 자료 행을 지우므로 RPC 뒤에는 경로를 읽을 수 없다.
    let rows = [
      { student_id: "student-1", storage_path: "student-1/guide.pdf" },
      { student_id: "student-1", storage_path: "student-1/round-1.pdf" },
    ];
    kit.state.rows.premium_materials = () => rows;
    kit.state.rpc.fn_delete_account = () => {
      rows = [];
      return { data: "deleted", error: null };
    };
  });

  test.each(["deleted", "anonymized"])(
    "%s 탈퇴는 그 학생의 자료 파일을 premium-materials 버킷에서 지운다",
    async (mode) => {
      const drop = kit.state.rpc.fn_delete_account;
      kit.state.rpc.fn_delete_account = (args) => {
        drop?.(args);
        return { data: mode, error: null };
      };

      const res = await withdraw();

      expect(res.status).toBe(200);
      expect(storage.removed).toEqual([
        {
          bucket: "premium-materials",
          paths: ["student-1/guide.pdf", "student-1/round-1.pdf"],
        },
      ]);
    },
  );

  test("자료가 0개면 저장소를 부르지 않는다(버킷이 아직 없는 환경)", async () => {
    kit.state.rows.premium_materials = () => [];

    const res = await withdraw();

    expect(res.status).toBe(200);
    expect(storage.removed).toEqual([]);
  });

  test("파일 삭제가 실패해도 탈퇴는 끝내고 남은 경로를 로그로 남긴다", async () => {
    storage.error = { message: "boom" };

    const res = await withdraw();

    expect(res.status).toBe(200);
    expect(console.error).toHaveBeenCalledWith(
      "[delete-account] premium material removal failed user=student-1",
      ["student-1/guide.pdf", "student-1/round-1.pdf"],
      "boom",
    );
  });

  test("fn_delete_account 가 실패하면 파일을 지우지 않는다", async () => {
    kit.state.rpc.fn_delete_account = () => ({
      data: null,
      error: { code: "XX000" },
    });

    const res = await withdraw();

    expect(res.status).toBe(500);
    expect(storage.removed).toEqual([]);
  });

  test("자료 경로를 읽지 못하면 아무것도 지우지 않고 500 이다", async () => {
    kit.state.selectErrors.premium_materials = { message: "boom" };

    const res = await withdraw();

    expect(res.status).toBe(500);
    expect(kit.state.events).not.toContain("rpc:fn_delete_account");
  });
});
