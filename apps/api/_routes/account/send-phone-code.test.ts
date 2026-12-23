// POST /api/send-phone-code 의 입력 검사, 한도, 발송, 저장과 응답 모양(problem). 기관별 중복은 send-phone-code.tenant.test.ts.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  limit: { allowed: true } as {
    allowed: boolean;
    reason?: string;
    retryAfter?: number;
  },
  limitCalls: 0,
  limitError: null as unknown,
  sent: [] as { phone: string; code: string }[],
  sendResult: { ok: true, channel: "alimtalk", dryRun: false } as unknown,
  inserted: [] as Record<string, unknown>[],
  insertError: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("#api/_lib/phoneCode.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/phoneCode.js")>()),
  checkSendLimits: async () => {
    state.limitCalls += 1;
    if (state.limitError) throw state.limitError;
    return state.limit;
  },
}));

vi.mock("#api/_lib/messaging/aligo.js", () => ({
  getChannel: () => "alimtalk",
  isDryRun: () => false,
  sendVerificationCode: async (input: { phone: string; code: string }) => {
    state.sent.push(input);
    return state.sendResult;
  },
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { sendPhoneCode } from "#api/_routes/account/send-phone-code.js";

const app = createRootApp().route("/api/send-phone-code", sendPhoneCode);

const send = (
  body: Record<string, unknown>,
  headers: Record<string, string> = { "x-forwarded-for": "1.1.1.1" },
) =>
  app.request("/api/send-phone-code", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  process.env.PHONE_CODE_SECRET = "x".repeat(32);
  const fake = createFakeSupabase(createFakeDb());
  state.limit = { allowed: true };
  state.limitCalls = 0;
  state.limitError = null;
  state.sent = [];
  state.sendResult = { ok: true, channel: "alimtalk", dryRun: false };
  state.inserted = [];
  state.insertError = null;
  state.db = {
    ...fake,
    from: (table: string) =>
      table === "phone_verifications"
        ? {
            insert: async (row: Record<string, unknown>) => {
              state.inserted.push(row);
              return { error: state.insertError };
            },
          }
        : fake.from(table),
  };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("send-phone-code 입력", () => {
  test("휴대폰 번호 형식이 틀리면 400 problem 이고 code 는 invalid_phone 이다", async () => {
    const response = await send({ phone: "02-123-4567" });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(await response.json()).toMatchObject({
      status: 400,
      code: "invalid_phone",
      detail: "휴대폰 번호 형식이 올바르지 않습니다.",
    });
  });

  test("phone 이 문자열이 아니면 400 VALIDATION_FAILED 다", async () => {
    const response = await send({ phone: 1012345678 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("POST 가 아니면 405 에 Allow 를 싣는다", async () => {
    const response = await app.request("/api/send-phone-code");

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

describe("send-phone-code 한도", () => {
  test("한도에 걸리면 429 problem 에 Retry-After 와 retry_after 를 싣는다", async () => {
    state.limit = { allowed: false, reason: "cooldown", retryAfter: 42 };

    const response = await send({ phone: "010-1234-5678" });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(await response.json()).toMatchObject({
      code: "cooldown",
      retry_after: 42,
      detail: "잠시 후에 다시 시도해 주세요.",
    });
    expect(state.sent).toHaveLength(0);
  });

  test("retryAfter 가 없으면 쿨타임 60초로 답한다", async () => {
    state.limit = { allowed: false, reason: "daily_limit" };

    const response = await send({ phone: "010-1234-5678" });

    expect(response.headers.get("retry-after")).toBe("60");
    expect(await response.json()).toMatchObject({
      code: "daily_limit",
      retry_after: 60,
      detail: "오늘 요청 가능한 횟수를 초과했습니다. 내일 다시 시도해 주세요.",
    });
  });
});

describe("send-phone-code 발송과 저장", () => {
  test("발송에 성공하면 해시만 저장하고 평문 코드는 응답에 담지 않는다", async () => {
    const response = await send({
      phone: "010-1234-5678",
      purpose: "find_account",
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      expires_in: 180,
      cooldown: 60,
      dry_run: false,
      channel: "alimtalk",
    });
    expect(state.sent).toHaveLength(1);
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      phone: "01012345678",
      purpose: "find_account",
      request_ip: "1.1.1.1",
    });
    expect(JSON.stringify(state.inserted[0])).not.toContain(
      state.sent[0]?.code ?? "unreachable",
    );
  });

  test("모르는 purpose 는 signup 으로 저장한다", async () => {
    await send({ phone: "010-1234-5678", purpose: "nope" });

    expect(state.inserted[0]).toMatchObject({ purpose: "signup" });
  });

  test("발송이 실패하면 502 send_failed 이고 저장하지 않는다", async () => {
    state.sendResult = {
      ok: false,
      channel: "alimtalk",
      providerCode: "E",
      providerMessage: "m",
    };

    const response = await send({
      phone: "010-1234-5678",
      purpose: "find_account",
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      code: "send_failed",
      detail: "인증번호 발송에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(state.inserted).toHaveLength(0);
  });

  test("저장이 실패하면 500 store_failed 다", async () => {
    state.insertError = { message: "db down" };

    const response = await send({
      phone: "010-1234-5678",
      purpose: "find_account",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "store_failed",
      detail: "인증번호 처리 중 문제가 발생했습니다. 다시 시도해 주세요.",
    });
  });

  test("조회 중 예외가 나면 500 unknown 이다", async () => {
    state.db = {
      ...(state.db as object),
      from: () => {
        throw new Error("boom");
      },
    };
    state.limit = { allowed: true };

    const response = await send({ phone: "010-1234-5678", purpose: "signup" });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "unknown",
      detail: "인증번호 발송 중 오류가 발생했습니다.",
    });
  });

  test("설정 누락 오류는 server_misconfigured 로 구분한다", async () => {
    delete process.env.PHONE_CODE_SECRET;

    const response = await send({
      phone: "010-1234-5678",
      purpose: "find_account",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "server_misconfigured",
    });
  });
});

describe("send-phone-code 읽기 순서", () => {
  // 한도 읽기는 번호와 IP 만 필요해서 소속 확인, 번호 중복 조회와 함께 시작한다.
  // 결과는 원래 순서(소속 400/429, 번호 409, 한도 429)대로 본다.
  test("한도 읽기는 소속 확인이 끝나기를 기다리지 않고 함께 시작한다", async () => {
    process.env.SITE = "schoolmentor";
    let release: (value: unknown) => void = () => {};
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    state.db = { ...(state.db as object), rpc: () => gate };

    const pending = send({
      phone: "010-1234-5678",
      purpose: "signup",
      tenant_code: "AAAA",
    });

    await vi.waitFor(() => expect(state.limitCalls).toBe(1));
    release({ data: [], error: null });
    expect((await pending).status).toBe(400);
  });

  test("앞선 확인이 응답을 정하면 한도 읽기가 던져도 그 응답이 나간다", async () => {
    process.env.SITE = "schoolmentor";
    state.limitError = new Error("limit read failed");
    state.db = {
      ...(state.db as object),
      rpc: async () => ({ data: [], error: null }),
    };

    const response = await send({
      phone: "010-1234-5678",
      purpose: "signup",
      tenant_code: "ZZZZ",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "tenant_not_found" });
  });

  test("한도 읽기가 던지면 앞선 확인을 지난 뒤 500 unknown 이다", async () => {
    state.limitError = new Error("limit read failed");

    const response = await send({
      phone: "010-1234-5678",
      purpose: "find_account",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "unknown" });
  });
});
