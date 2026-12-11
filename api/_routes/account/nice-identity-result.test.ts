// POST /api/nice-identity-result 계약 검증. 가입 전 법정대리인 본인확인의 mobile 을 requestId 로 다시 조회한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callsOf,
  createRecorder,
  firstQuery,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { niceIdentityResult } from "#api/_routes/account/nice-identity-result.js";

const app = createRootApp().route(
  "/api/nice-identity-result",
  niceIdentityResult,
);

function useRows(respond: Respond) {
  const recorder = createRecorder({ identity_verifications: respond });
  kit.admin = recorder;
  return recorder;
}

function post(body: unknown) {
  return app.request("/api/nice-identity-result", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/nice-identity-result", () => {
  test("검증된 행이 있으면 숫자만 남긴 mobile 을 돌려준다(ok 필드 없음)", async () => {
    const recorder = useRows(() => ({
      data: { mobile: "010-1234-5678" },
      error: null,
    }));

    const response = await post({ requestId: "  WEabc  " });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ mobile: "01012345678" });
    const query = firstQuery(recorder, "identity_verifications");
    expect(argsOf(query, "select")).toEqual(["mobile"]);
  });

  test("verified, under14_guardian, 미소비, 30분 이내 행만 본다", async () => {
    const recorder = useRows(() => ({ data: { mobile: "" }, error: null }));

    await post({ requestId: "WEabc" });

    const query = firstQuery(recorder, "identity_verifications");
    expect(callsOf(query, "eq").map((call) => call.args)).toEqual([
      ["request_id", "WEabc"],
      ["status", "verified"],
      ["purpose", "under14_guardian"],
    ]);
    expect(argsOf(query, "is")).toEqual(["consumed_at", null]);
    expect(argsOf(query, "gt")?.[0]).toBe("verified_at");
  });

  test("행이 없으면 404 not_found problem", async () => {
    useRows(() => ({ data: null, error: null }));

    const response = await post({ requestId: "WEabc" });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toMatchObject({
      code: "not_found",
      detail: "본인확인 정보를 찾을 수 없습니다.",
    });
  });

  test.each([
    ["빈 requestId", { requestId: "  " }],
    ["128자 초과", { requestId: "x".repeat(129) }],
    ["requestId 없음", {}],
  ])(
    "%s 는 400 VALIDATION_FAILED 이고 errors[0].message 에 옛 문구가 든다",
    async (_name, body) => {
      useRows(() => ({ data: null, error: null }));

      const response = await post(body);
      const problem = await response.json();

      expect(response.status).toBe(400);
      expect(problem.code).toBe("VALIDATION_FAILED");
      expect(problem.errors[0].message).toBe("요청 형식이 올바르지 않습니다.");
    },
  );

  test("DB 오류는 500 problem 으로 낸다", async () => {
    useRows(() => ({ data: null, error: new Error("db down") }));

    const response = await post({ requestId: "WEabc" });

    expect(response.status).toBe(500);
    expect((await response.json()).detail).toBe(
      "본인확인 정보를 조회하는 중 오류가 발생했습니다.",
    );
  });

  test("POST 외 메서드는 405 Allow: POST", async () => {
    const response = await app.request("/api/nice-identity-result");

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
