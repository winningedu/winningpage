// POST /api/create-consult-request: 로그인 없이도 쓰는 상담 신청. 토큰이 있고 QA 계정이면 접수하지 않는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { createConsultRequest } from "./create-consult-request.js";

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
) => {
  const res = await app.request("/api/create-consult-request", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "u1", email: "u1@t.local" };
  vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "true");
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
