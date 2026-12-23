// 위닝 마이페이지 쿠폰 칸의 라우트. 판정은 DB 함수(scripts/coupon-service.spec.sql)가 하고 여기는 호출 인자와 응답 매핑을 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  GOOD_TOKEN,
  kit,
  ME,
  SERVICE_ROLE,
} from "#api/_lib/mypage/mypage.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { serviceCoupons } from "#api/_routes/mypage/service-coupons.js";

const app = createRootApp().route(
  "/api/mypage/service-coupons",
  serviceCoupons,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };
// tz-literal-ok: 테스트가 보내는 브라우저 시간대
const HEADERS = { ...AUTH, "x-time-zone": "Asia/Seoul" };
const STUDENT = "0193aaaa-0000-7000-8000-000000000001";
const COUPON = "0193aaaa-0000-7000-8000-000000000002";

const list = async (headers: Record<string, string> = HEADERS) => {
  const res = await app.request("/api/mypage/service-coupons", { headers });
  return { status: res.status, body: await res.json() };
};

const claim = async (body: unknown) => {
  const res = await app.request("/api/mypage/service-coupons/claim", {
    method: "POST",
    headers: { ...HEADERS, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const ROW = {
  coupon_id: COUPON,
  title: "무료 진단",
  service_program_key: "diagnose",
  service_sessions: 1,
  service_months: null,
  valid_until: null,
  student_id: STUDENT,
  student_name: "김학생",
  claimed: false,
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/mypage/service-coupons", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await list({});
    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("본인 id 와 보는 시간대로 받을 수 있는 목록을 읽는다 (CPN-02#4.18)", async () => {
    kit.adminRpc.fn_service_coupon_list = { data: [ROW], error: null };
    const r = await list();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: SERVICE_ROLE,
        kind: "rpc",
        name: "fn_service_coupon_list",
        args: { p_user_id: ME, p_time_zone: "Asia/Seoul" }, // tz-literal-ok: 위 헤더 값
        chain: [],
      },
    ]);
  });

  test("시간대 헤더가 없으면 400 이고 대체값을 쓰지 않는다", async () => {
    const r = await list(AUTH);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("TIME_ZONE_REQUIRED");
    expect(kit.calls).toEqual([]);
  });
});

describe("POST /api/mypage/service-coupons/claim", () => {
  const answer = (status: string) => {
    kit.adminRpc.fn_claim_service_coupon = { data: { status }, error: null };
  };

  test("쿠폰 id 로 받는다. 받는 계정은 토큰의 본인이다 (CPN-02#4.19)", async () => {
    answer("claimed");
    const r = await claim({ student_id: STUDENT, coupon_id: COUPON });
    expect(r).toEqual({ status: 200, body: { status: "claimed" } });
    expect(kit.calls[0]?.args).toEqual({
      p_user_id: ME,
      p_student_id: STUDENT,
      p_coupon_id: COUPON,
    });
  });

  test("코드로 받는다 (CPN-05#3.2)", async () => {
    answer("claimed");
    await claim({ student_id: STUDENT, code: " SVC1 " });
    expect(kit.calls[0]?.args).toEqual({
      p_user_id: ME,
      p_student_id: STUDENT,
      p_code: "SVC1",
    });
  });

  test("같은 요청을 다시 보내면 이미 받았다는 결과를 200 으로 준다 (CPN-02#4.27)", async () => {
    answer("already_claimed");
    const r = await claim({ student_id: STUDENT, coupon_id: COUPON });
    expect(r).toEqual({ status: 200, body: { status: "already_claimed" } });
  });

  test.each([
    [
      "sold_out",
      409,
      "SERVICE_COUPON_SOLD_OUT",
      "발급 수량이 모두 소진되었습니다.",
    ],
    [
      "not_linked",
      403,
      "SERVICE_COUPON_NOT_LINKED",
      "연결된 자녀가 있어야 받을 수 있어요",
    ],
    [
      "no_time_zone",
      409,
      "SERVICE_COUPON_NO_TIME_ZONE",
      "학생 정보에 시간대가 없어 받을 수 없어요",
    ],
    [
      "not_found",
      404,
      "SERVICE_COUPON_NOT_FOUND",
      "유효하지 않은 쿠폰 코드예요.",
    ],
    [
      "not_available",
      409,
      "SERVICE_COUPON_NOT_AVAILABLE",
      "지금은 받을 수 없는 쿠폰이에요.",
    ],
    [
      "not_eligible",
      409,
      "SERVICE_COUPON_NOT_ELIGIBLE",
      "받을 수 있는 대상이 아니에요.",
    ],
    [
      "code_used",
      409,
      "SERVICE_COUPON_CODE_USED",
      "이미 사용한 쿠폰 코드예요.",
    ],
  ])("%s 는 %i 로 알린다 (CPN-02#4.20)", async (status, http, code, detail) => {
    answer(status);
    const r = await claim({ student_id: STUDENT, coupon_id: COUPON });
    expect(r.status).toBe(http);
    expect(r.body).toMatchObject({ code, detail });
  });

  test("쿠폰 id 와 코드를 함께 보내거나 둘 다 없으면 400 이다", async () => {
    for (const body of [
      { student_id: STUDENT },
      { student_id: STUDENT, coupon_id: COUPON, code: "SVC1" },
    ]) {
      expect((await claim(body)).status).toBe(400);
    }
    expect(kit.calls).toEqual([]);
  });
});
