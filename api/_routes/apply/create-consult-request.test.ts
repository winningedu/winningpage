// POST /api/create-consult-request: 로그인 없이도 쓰는 상담 신청. 토큰이 있고 QA 계정이면 접수하지 않는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

const notify = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/consult/notify.js", () => ({
  notifyConsultReceived: notify,
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { CONSULT_REQUEST_ERROR } from "@winning/shared/apply/create-consult-request.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { createConsultRequest } from "#api/_routes/apply/create-consult-request.js";

const VALID = {
  name: "김상담",
  phone: "010-1234-5678",
  email: "a@b.co",
  service: "대입컨설팅 프로그램",
  message: "문의",
  agree: true,
};

const app = createRootApp().route(
  "/api/create-consult-request",
  createConsultRequest,
);

const post = async (
  body: unknown,
  headers: Record<string, string> = { authorization: "Bearer token" },
  ip: string | null = "198.51.100.4",
) => {
  const res = await app.request("/api/create-consult-request", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(ip ? { "x-forwarded-for": ip } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "u1", email: "u1@t.local" };
  kit.state.rows.premium_consult_requests = () => ({
    id: "r1",
    created_at: "2026-12-01T06:05:00.000Z",
  });
  notify.mockReset();
  notify.mockResolvedValue(undefined);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/create-consult-request", () => {
  test("QA 계정이 보낸 상담 신청은 403 이고 저장하지 않는다", async () => {
    kit.state.rows.qa_accounts = () => ({ profile_id: "u1" });

    const r = await post(VALID);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      detail: "QA 계정이라 이 기능은 작동하지 않아요.",
      code: "QA_ACCOUNT_RESTRICTED",
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("QA 403 은 입력 검증 400 보다 먼저다", async () => {
    kit.state.rows.qa_accounts = () => ({ profile_id: "u1" });

    const r = await post({ ...VALID, name: "" });

    expect(r.status).toBe(403);
    expect(kit.state.inserts).toEqual([]);
  });

  test("토큰이 없는 요청은 익명으로 보고 저장한다", async () => {
    const r = await post(VALID, {});

    expect(r.status).toBe(200);
    expect(kit.state.inserts.map((i) => i.table)).toEqual([
      "premium_consult_requests",
    ]);
  });

  test("QA 가 아닌 계정의 상담 신청은 ok 없는 빈 바디로 저장된다", async () => {
    const r = await post(VALID);

    expect(r.status).toBe(200);
    expect(r.body).toEqual({});
    expect(kit.state.inserts[0]?.row).toEqual({
      name: "김상담",
      phone: "01012345678",
      email: "a@b.co",
      service: "대입컨설팅 프로그램",
      message: "문의",
    });
  });

  test("0 으로 시작하지 않는 10자리 번호는 400 이고 저장도 알림도 없다", async () => {
    const r = await post({ ...VALID, phone: "2931234567" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: CONSULT_REQUEST_ERROR.INVALID_PHONE,
    });
    expect(kit.state.inserts).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  test("휴대폰이 아닌 번호는 400 이다", async () => {
    const r = await post({ ...VALID, phone: "02-1234-5678" });

    expect(r.status).toBe(400);
    expect(kit.state.inserts).toEqual([]);
  });

  test("하이픈 없는 휴대폰 번호는 받는다", async () => {
    const r = await post({ ...VALID, phone: "01012345678" });

    expect(r.status).toBe(200);
    expect(kit.state.inserts[0]?.row).toMatchObject({ phone: "01012345678" });
  });
});

describe("POST /api/create-consult-request - 담당자 알림", () => {
  test("저장 뒤 담당자 알림을 한 번 부른다", async () => {
    const r = await post(VALID);

    expect(r.status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.anything(), {
      route: "consultRequest",
      table: "premium_consult_requests",
      rowId: "r1",
      applicantName: "김상담",
      receivedAt: "2026-12-01T06:05:00.000Z",
      authorId: null,
    });
  });

  test("알림이 던져도 200 이다", async () => {
    notify.mockRejectedValue(new Error("boom"));

    const r = await post(VALID);

    expect(r.status).toBe(200);
    expect(r.body).toEqual({});
  });

  test("저장하지 못한 요청은 알림을 부르지 않는다", async () => {
    kit.state.insertErrors.premium_consult_requests = { code: "XX000" };

    const r = await post(VALID);

    expect(r.status).toBe(500);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("POST /api/create-consult-request - 입력 검증은 problem 과 code 로 답한다", () => {
  test.each([
    [{ name: " " }, "이름을 정확히 입력해 주세요.", "invalid_name"],
    [
      { phone: "abc" },
      "휴대폰 번호 형식이 올바르지 않습니다.",
      "invalid_phone",
    ],
    [
      { phone: "010-12" },
      "휴대폰 번호 형식이 올바르지 않습니다.",
      "invalid_phone",
    ],
    [{ email: "x" }, "이메일 형식이 올바르지 않습니다.", "invalid_email"],
    [{ service: "없는 분야" }, "상담 분야를 선택해 주세요.", "invalid_service"],
    [
      { message: "가".repeat(1001) },
      "문의 내용은 1000자 이내로 입력해 주세요.",
      "message_too_long",
    ],
    [
      { agree: false },
      "개인정보 수집\u00b7이용에 동의해 주세요.",
      "agreement_required",
    ],
  ])("%j 는 400 %s", async (patch, detail, code) => {
    const r = await post({ ...VALID, ...patch });

    expect(r.status).toBe(400);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({ detail, code });
    expect(r.body).not.toHaveProperty("ok");
    expect(kit.state.inserts).toEqual([]);
  });
});

describe("POST /api/create-consult-request - 중복 제출", () => {
  test("최근 60초 안에 같은 번호가 있으면 429 이고 저장하지 않는다", async () => {
    kit.state.rows.premium_consult_requests = () => [{ id: "r1" }];

    const r = await post(VALID);

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      detail: "잠시 후 다시 시도해 주세요.",
      code: "duplicate_request",
    });
    expect(kit.state.inserts).toEqual([]);
  });
});

describe("POST /api/create-consult-request - IP 당 한도", () => {
  test("저장 전에 IP 당 1시간 5회 시도를 센다", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_take_ip_attempt = (args) => {
      calls.push(args);
      return { data: null, error: null };
    };

    const r = await post(VALID);

    expect(r.status).toBe(200);
    expect(calls).toEqual([
      {
        p_scope: "consult_request",
        p_ip: "198.51.100.4",
        p_max: 5,
        p_window_seconds: 3600,
      },
    ]);
  });

  test("한도(WC109)에 닿으면 429 rate_limited 이고 저장하지 않는다", async () => {
    kit.state.rpc.fn_take_ip_attempt = () => ({
      data: null,
      error: { code: "WC109", message: "ip_attempts_exceeded" },
    });

    const r = await post(VALID);

    expect(r.status).toBe(429);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({
      code: CONSULT_REQUEST_ERROR.RATE_LIMITED,
      detail: "상담 신청이 많아 잠시 막혔어요. 1시간 뒤 다시 시도해 주세요.",
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("IP 를 모르면 400 client_ip_missing 이고 저장하지 않는다", async () => {
    const r = await post(VALID, {}, null);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: CONSULT_REQUEST_ERROR.CLIENT_IP_MISSING,
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("입력이 틀린 요청은 시도로 세지 않는다", async () => {
    const r = await post({ ...VALID, name: "" });

    expect(r.status).toBe(400);
    expect(kit.state.events).not.toContain("rpc:fn_take_ip_attempt");
  });
});

describe("POST /api/create-consult-request - 서비스 선택지는 사이트별이다", () => {
  test("스쿨멘토는 이용안내 서비스 선택지를 같은 테이블에 저장한다", async () => {
    vi.stubEnv("SITE", "schoolmentor");

    const r = await post({ ...VALID, service: "목표관리" });

    expect(r.status).toBe(200);
    expect(kit.state.inserts[0]?.row).toMatchObject({ service: "목표관리" });
  });

  test("스쿨멘토는 프리미엄 서비스 선택지를 받지 않는다", async () => {
    vi.stubEnv("SITE", "schoolmentor");

    const r = await post(VALID);

    expect(r.status).toBe(400);
    expect(kit.state.inserts).toEqual([]);
  });

  test("위닝에듀는 이용안내 서비스 선택지를 받지 않는다", async () => {
    vi.stubEnv("SITE", "winning");

    const r = await post({ ...VALID, service: "목표관리" });

    expect(r.status).toBe(400);
    expect(kit.state.inserts).toEqual([]);
  });
});
