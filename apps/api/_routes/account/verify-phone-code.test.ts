// POST /api/verify-phone-code 의 검증 판정과 응답 모양(problem).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { hashCode } from "#api/_lib/phoneCode.js";
import { verifyPhoneCode } from "#api/_routes/account/verify-phone-code.js";

const app = createRootApp().route("/api/verify-phone-code", verifyPhoneCode);

const PHONE = "01012345678";
let db: FakeDb;

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "v1",
  phone: PHONE,
  purpose: "signup",
  code_hash: hashCode(PHONE, "123456"),
  attempt_count: 0,
  expires_at: "2999-01-01T00:00:00Z",
  verified_at: null,
  consumed_at: null,
  created_at: "2026-11-30T00:00:00Z",
  ...overrides,
});

function setup(rows: Record<string, unknown>[]) {
  db = createFakeDb({ tables: { phone_verifications: rows } });
  state.db = createFakeSupabase(db);
}

const verify = (body: Record<string, unknown>) =>
  app.request("/api/verify-phone-code", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: "010-1234-5678", code: "123456", ...body }),
  });

const saved = () => db.tables.phone_verifications?.[0];

beforeEach(() => {
  process.env.PHONE_CODE_SECRET = "x".repeat(32);
  setup([row()]);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("verify-phone-code 성공", () => {
  test("맞는 코드면 verified 로 답하고 verified_at 만 찍는다", async () => {
    const response = await verify({});

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verified: true });
    expect(saved()?.verified_at).toEqual(expect.any(String));
    expect(saved()?.consumed_at).toBeNull();
  });

  test("purpose 가 맞으면 통과한다", async () => {
    expect((await verify({ purpose: "signup" })).status).toBe(200);
  });
});

describe("verify-phone-code 입력", () => {
  test("번호 형식이 틀리면 400 invalid_phone 이다", async () => {
    const response = await verify({ phone: "123" });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(await response.json()).toMatchObject({
      code: "invalid_phone",
      detail: "휴대폰 번호 형식이 올바르지 않습니다.",
    });
  });

  test("코드가 6자리 숫자가 아니면 400 invalid_code_format 이다", async () => {
    const response = await verify({ code: "12ab56" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "invalid_code_format",
      detail: "인증번호 6자리를 입력해 주세요.",
    });
  });

  test("번호 검사가 코드 검사보다 먼저다", async () => {
    const response = await verify({ phone: "123", code: "x" });

    expect(await response.json()).toMatchObject({ code: "invalid_phone" });
  });

  test("code 가 문자열이 아니면 400 VALIDATION_FAILED 다", async () => {
    const response = await verify({ code: 123456 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("verify-phone-code 판정", () => {
  test("발송 건이 없으면 400 code_not_found 다", async () => {
    setup([]);

    const response = await verify({});

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "code_not_found",
      detail: "인증번호를 먼저 요청해 주세요.",
    });
  });

  test("소비된 건은 대상이 아니다", async () => {
    setup([row({ consumed_at: "2026-11-30T00:01:00Z" })]);

    expect(await (await verify({})).json()).toMatchObject({
      code: "code_not_found",
    });
  });

  test("purpose 가 다르면 400 purpose_mismatch 이고 시도 횟수를 올리지 않는다", async () => {
    const response = await verify({ purpose: "phone_change" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "purpose_mismatch" });
    expect(saved()?.attempt_count).toBe(0);
  });

  test("만료됐으면 400 code_expired 다", async () => {
    setup([row({ expires_at: "2020-01-01T00:00:00Z" })]);

    const response = await verify({});

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "code_expired",
      detail: "인증번호가 만료되었습니다. 다시 요청해 주세요.",
    });
  });

  test("시도 횟수를 넘겼으면 429 too_many_attempts 다", async () => {
    setup([row({ attempt_count: 5 })]);

    const response = await verify({});

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      code: "too_many_attempts",
      detail: "시도 횟수를 초과했습니다. 인증번호를 다시 요청해 주세요.",
    });
  });

  test("틀린 코드면 400 code_mismatch 에 남은 횟수를 싣고 시도 횟수를 올린다", async () => {
    const response = await verify({ code: "000000" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "code_mismatch",
      remaining_attempts: 4,
      detail: "인증번호가 일치하지 않습니다.",
    });
    expect(saved()?.attempt_count).toBe(1);
    expect(saved()?.verified_at).toBeNull();
  });

  test("맞는 코드도 시도 횟수를 먼저 올린다", async () => {
    await verify({});

    expect(saved()?.attempt_count).toBe(1);
  });

  test("DB 읽기가 실패하면 500 unknown 이다", async () => {
    state.db = {
      from: () => {
        throw new Error("db down");
      },
    };

    const response = await verify({});

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "unknown",
      detail: "인증번호 확인 중 오류가 발생했습니다.",
    });
  });
});
