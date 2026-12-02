// POST /api/auth/kakao/unlink 계약 검증. 연결 해제. 행을 먼저 지우고 카카오 끊기와 알림톡은 그 뒤다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));
vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (process.env[key]) return process.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

const mocks = vi.hoisted(() => ({ unlink: vi.fn(), notify: vi.fn() }));
vi.mock("../../../_lib/auth/kakao/client.js", () => ({
  unlinkKakaoUserBestEffort: mocks.unlink,
}));
vi.mock("../../../_lib/auth/kakao/notify.js", () => ({
  notifyKakaoLink: mocks.notify,
}));

const kakaoAudit = vi.hoisted(() => vi.fn());
vi.mock("../../../_lib/auth/kakao/audit.js", () => ({
  auditKakaoLink: kakaoAudit,
  hashKakaoId: () => "hashed",
}));
beforeEach(() => {
  kakaoAudit.mockClear();
});

import { createRootApp } from "../../../_lib/hono/root.js";
import { unlink } from "./unlink.js";

const app = createRootApp().route("/api/auth/kakao/unlink", unlink);

const ENV = {
  KAKAO_REST_API_KEY: "rest-key",
  KAKAO_CLIENT_SECRET: "client-secret",
  KAKAO_ADMIN_KEY: "admin-key",
  KAKAO_SIGNING_SECRET: "s".repeat(44),
  PUBLIC_SITE_URL: "https://www.winning.example",
  SUPABASE_URL: "http://127.0.0.1:54421",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

const post = (
  headers: Record<string, string> = { authorization: "Bearer good" },
) => app.request("/api/auth/kakao/unlink", { method: "POST", headers });

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  kit.state.user = { id: "u1", email: "member@example.com" };
  kit.state.rows.kakao_links = (f) =>
    f.user_id === "u1" ? { kakao_id: 77 } : null;
  kit.state.rpc.fn_user_has_password = () => ({ data: true, error: null });
  mocks.unlink.mockReset();
  mocks.unlink.mockImplementation(async () => {
    kit.state.events.push("kakao:unlink");
    return true;
  });
  mocks.notify.mockReset();
  mocks.notify.mockImplementation(async () => {
    kit.state.events.push("notify");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth/kakao/unlink", () => {
  test("토큰이 없으면 401", async () => {
    const response = await post({});
    expect(response.status).toBe(401);
    expect(kit.state.deletes).toEqual([]);
  });

  test("연결이 없으면 404 KAKAO_NOT_LINKED", async () => {
    kit.state.rows.kakao_links = () => null;
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "KAKAO_NOT_LINKED" });
    expect(kit.state.deletes).toEqual([]);
    expect(mocks.unlink).not.toHaveBeenCalled();
  });

  test("비밀번호가 없으면 409 KAKAO_UNLINK_NEEDS_PASSWORD 이고 아무것도 지우지 않는다", async () => {
    kit.state.rpc.fn_user_has_password = () => ({ data: false, error: null });
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_UNLINK_NEEDS_PASSWORD",
    });
    expect(kit.state.deletes).toEqual([]);
    expect(mocks.unlink).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("204. 행을 지운 뒤 카카오 끊기, 그 뒤 해제 알림톡", async () => {
    const response = await post();

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(kit.state.deletes).toEqual([
      { table: "kakao_links", filters: { user_id: "u1" } },
    ]);
    expect(mocks.unlink).toHaveBeenCalledWith(77, "[auth/kakao/unlink]");
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      "kakaoUnlinked",
      expect.any(Date),
    );
    const order = kit.state.events.filter((e) =>
      ["delete:kakao_links", "kakao:unlink", "notify"].includes(e),
    );
    expect(order).toEqual(["delete:kakao_links", "kakao:unlink", "notify"]);
  });

  test.each([
    [true, "unlinked"],
    [false, "unlinked_local_only"],
  ])(
    "카카오 끊기가 %s 이면 감사 로그 outcome %s",
    async (kakaoSide, outcome) => {
      mocks.unlink.mockResolvedValue(kakaoSide);
      expect((await post()).status).toBe(204);
      expect(kakaoAudit).toHaveBeenCalledTimes(1);
      expect(kakaoAudit).toHaveBeenCalledWith({
        event: "unlink",
        source: "mypage",
        userId: "u1",
        kakaoId: 77,
        outcome,
      });
    },
  );

  test("행을 지우지 못하면 500 이고 카카오 끊기와 알림톡을 하지 않는다", async () => {
    kit.state.deleteErrors.kakao_links = { message: "boom" };
    const response = await post();
    expect(response.status).toBe(500);
    expect(mocks.unlink).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(kakaoAudit).not.toHaveBeenCalled();
  });

  test("GET 은 405, Allow: POST", async () => {
    const response = await app.request("/api/auth/kakao/unlink", {
      headers: { authorization: "Bearer good" },
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
