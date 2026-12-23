// GET|POST /api/nice-identity-callback 계약 검증.
// NICE 표준창이 사용자를 돌려보내는 지점이라 응답 모양(상태, Content-Type, Cache-Control, HTML 본문)이 바뀌면 안 된다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createRecorder, type Query } from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  env: {} as Record<string, string>,
  row: null as unknown,
  selectError: null as unknown,
  updateError: null as unknown,
  fetchAuthResult: vi.fn(),
  recorder: undefined as ReturnType<typeof createRecorder> | undefined,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (kit.env[key]) return kit.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.recorder,
}));

vi.mock("#api/_lib/niceIdentity.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/niceIdentity.js")>()),
  fetchAuthResult: kit.fetchAuthResult,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { niceIdentityCallback } from "#api/_routes/account/nice-identity-callback.js";

const app = createRootApp().route(
  "/api/nice-identity-callback",
  niceIdentityCallback,
);

const PENDING_ROW = {
  id: "row-1",
  status: "pending",
  purpose: "under14_guardian",
  transaction_id: "tx-1",
  expires_at: "2026-11-30T01:00:00.000Z",
};

interface Outcome {
  status: number;
  contentType: string | undefined;
  cacheControl: string | undefined;
  body: string;
  calls: { table: string; calls: Query["calls"] }[];
}

interface Input {
  method?: string;
  query?: Record<string, string>;
  form?: Record<string, string>;
  json?: Record<string, string>;
}

async function callNew(input: Input): Promise<Outcome> {
  const search = new URLSearchParams(input.query ?? {}).toString();
  const init: RequestInit = { method: input.method ?? "GET" };
  if (input.form) {
    init.headers = { "content-type": "application/x-www-form-urlencoded" };
    init.body = new URLSearchParams(input.form).toString();
  } else if (input.json) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(input.json);
  }
  const response = await app.request(
    `/api/nice-identity-callback${search ? `?${search}` : ""}`,
    init,
  );
  return finish(response.status, {
    body: await response.text(),
    headers: {
      "content-type": response.headers.get("content-type") ?? "",
      "cache-control": response.headers.get("cache-control") ?? "",
    },
  });
}

function queries(): Query[] {
  return kit.recorder?.queries ?? [];
}

function finish(
  status: number,
  out: { body: string; headers: Record<string, string> },
): Outcome {
  return {
    status,
    contentType: out.headers["content-type"] || undefined,
    cacheControl: out.headers["cache-control"] || undefined,
    body: stripScriptComments(out.body),
    calls: queries().map(({ table, calls }) => ({ table, calls })),
  };
}

/** 스크립트 안 주석 줄은 로직이 아니라 설명이고, 옮기며 글자(줄표 등)가 달라졌다. 나머지 본문은 한 글자도 같아야 한다. */
function stripScriptComments(body: string): string {
  return body.replace(/^\s*\/\/.*\n/gm, "");
}

function reset() {
  kit.recorder = createRecorder({
    identity_verifications: (query) =>
      query.calls.some((call) => call.method === "update")
        ? { error: kit.updateError }
        : { data: kit.row, error: kit.selectError },
  });
}

/** 결과 페이지가 부모 창에 보내는 payload 를 본문에서 꺼낸다. */
function payloadOf(body: string): Record<string, unknown> {
  const match = /var payload = (.*);\n/.exec(body);
  if (!match?.[1]) throw new Error("payload 가 없습니다.");
  return JSON.parse(match[1]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T00:00:00.000Z"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  kit.env = {
    NICE_RETURN_URL: "https://example.test/api/nice-identity-callback",
    PUBLIC_SITE_URL: "https://example.test",
  };
  kit.row = PENDING_ROW;
  kit.selectError = null;
  kit.updateError = null;
  kit.fetchAuthResult.mockReset();
  kit.fetchAuthResult.mockResolvedValue({
    birthdate: "19800101",
    ci: "ci",
    di: "di",
    name: "홍길동",
    gender: "1",
    national_info: "0",
    mobile_no: "010-1234-5678",
    mobile_co: "1",
    auth_method: "M",
  });
  reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Scenario {
  name: string;
  input: Input;
  setup?: () => void;
  status: number;
  payload: Record<string, unknown>;
}

const OK_QUERY = { rid: "WEreq1", web_transaction_id: "wtx-1" };

const fail = (reason: string) => ({ ok: false, verify: "failed", reason });

const SCENARIOS: Scenario[] = [
  {
    name: "rid 없음",
    input: {},
    status: 200,
    payload: fail("invalid_request"),
  },
  {
    name: "표준창을 닫아 web_transaction_id 없음",
    input: { query: { rid: "WEreq1" } },
    status: 200,
    payload: fail("canceled"),
  },
  {
    name: "모르는 rid",
    input: { query: OK_QUERY },
    setup: () => {
      kit.row = null;
    },
    status: 200,
    payload: fail("unknown_request"),
  },
  {
    name: "이미 처리된 요청",
    input: { query: OK_QUERY },
    setup: () => {
      kit.row = { ...PENDING_ROW, status: "verified" };
    },
    status: 200,
    payload: fail("already_processed"),
  },
  {
    name: "transaction_id 없는 행",
    input: { query: OK_QUERY },
    setup: () => {
      kit.row = { ...PENDING_ROW, transaction_id: null };
    },
    status: 200,
    payload: fail("server_error"),
  },
  {
    name: "만료된 요청",
    input: { query: OK_QUERY },
    setup: () => {
      kit.row = { ...PENDING_ROW, expires_at: "2026-11-29T00:00:00.000Z" };
    },
    status: 200,
    payload: fail("timeout"),
  },
  {
    name: "무결성 검증 실패",
    input: { query: OK_QUERY },
    setup: () => {
      kit.fetchAuthResult.mockRejectedValue(
        Object.assign(new Error("integrity"), { integrityFailed: true }),
      );
    },
    status: 200,
    payload: fail("invalid_signature"),
  },
  {
    name: "NICE 가 result_code 로 거절",
    input: { query: OK_QUERY },
    setup: () => {
      kit.fetchAuthResult.mockRejectedValue(
        Object.assign(new Error("rejected"), { niceResultCode: "2100" }),
      );
    },
    status: 200,
    payload: fail("invalid_result"),
  },
  {
    name: "NICE 연결 실패",
    input: { query: OK_QUERY },
    setup: () => {
      kit.fetchAuthResult.mockRejectedValue(new Error("ECONNRESET"));
    },
    status: 200,
    payload: fail("vendor_unavailable"),
  },
  {
    name: "저장 실패",
    input: { query: OK_QUERY },
    setup: () => {
      kit.updateError = new Error("update failed");
    },
    status: 200,
    payload: fail("server_error"),
  },
  {
    name: "법정대리인이 성인이면 성공(숫자만 남긴 mobile 을 싣는다)",
    input: { query: OK_QUERY },
    status: 200,
    payload: {
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "false",
      age: 46,
      mobile: "01012345678",
    },
  },
  {
    name: "법정대리인이 미성년이면 guardian_age",
    input: { query: OK_QUERY },
    setup: () => {
      kit.fetchAuthResult.mockResolvedValue({ birthdate: "20200101" });
    },
    status: 200,
    payload: fail("guardian_age"),
  },
  {
    name: "signup 목적은 미성년이어도 성공하고 값이 없으면 빈 문자열",
    input: { query: OK_QUERY },
    setup: () => {
      kit.row = { ...PENDING_ROW, purpose: "signup" };
      kit.fetchAuthResult.mockResolvedValue({ birthdate: "20200101" });
    },
    status: 200,
    payload: {
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "true",
      age: 6,
      mobile: "",
    },
  },
  {
    name: "POST 폼 본문의 값도 읽는다",
    input: { method: "POST", form: OK_QUERY },
    status: 200,
    payload: {
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "false",
      age: 46,
      mobile: "01012345678",
    },
  },
  {
    name: "POST JSON 본문의 값도 읽는다",
    input: { method: "POST", json: OK_QUERY },
    status: 200,
    payload: {
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "false",
      age: 46,
      mobile: "01012345678",
    },
  },
  {
    name: "쿼리가 본문보다 먼저다",
    input: {
      method: "POST",
      query: { rid: "WEreq1", web_transaction_id: "wtx-1" },
      form: { rid: "WEother", web_transaction_id: "wtx-2" },
    },
    status: 200,
    payload: {
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "false",
      age: 46,
      mobile: "01012345678",
    },
  },
];

describe("callback 응답", () => {
  test.each(SCENARIOS)("$name", async (scenario) => {
    scenario.setup?.();
    reset();
    const after = await callNew(scenario.input);

    expect(after.status).toBe(scenario.status);
    expect(after.contentType).toBe("text/html; charset=utf-8");
    expect(after.cacheControl).toBe("no-store");
    expect(payloadOf(after.body)).toEqual({
      type: "nice-identity",
      ...scenario.payload,
    });
  });

  test("NICE_RETURN_URL 도 PUBLIC_SITE_URL 도 없으면 500 JSON", async () => {
    kit.env = {};
    reset();
    const after = await callNew({ query: OK_QUERY });

    expect(after.status).toBe(500);
    expect(JSON.parse(after.body)).toEqual({
      ok: false,
      reason: "server_misconfigured",
    });
  });

  test("성공 HTML 본문", async () => {
    const after = await callNew({ query: OK_QUERY });

    expect(after.body).toMatchInlineSnapshot(`
      "<!doctype html>
      <meta charset="utf-8">
      <title>본인확인</title>
      <body style="font:14px/1.6 system-ui,sans-serif;padding:24px;text-align:center">
      <p>본인확인 결과를 처리하고 있습니다…</p>
      <script>
      (function () {
        var payload = {"type":"nice-identity","ok":true,"verify":"success","rid":"WEreq1","is_under14":"false","age":46,"mobile":"01012345678"};
        var origin = "https://example.test";
        try {
          localStorage.setItem(
            'winning:nice-identity',
            JSON.stringify({ at: Date.now(), payload: payload })
          );
        } catch (e) {}

        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, origin);
            window.close();
            return;
          }
        } catch (e) {}
        location.replace("https://example.test/signup?ok=true&verify=success&rid=WEreq1&is_under14=false&age=46&mobile=01012345678");
      })();
      </script>
      </body>"
    `);
  });

  test("성공하면 pending 행만 verified 로 바꾼다", async () => {
    await callNew({ query: OK_QUERY });
    const [select, update] = queries();

    expect(select?.calls[0]).toEqual({
      method: "select",
      args: ["id, status, purpose, transaction_id, expires_at"],
    });
    expect(select?.calls[1]).toEqual({
      method: "eq",
      args: ["request_id", "WEreq1"],
    });
    expect(update?.calls[0]?.args[0]).toMatchObject({
      status: "verified",
      web_transaction_id: "wtx-1",
      mobile: "010-1234-5678",
      birth_date: "1980-01-01",
      is_under14: false,
      verified_at: "2026-11-30T00:00:00.000Z",
    });
    expect(update?.calls.slice(1)).toEqual([
      { method: "eq", args: ["id", "row-1"] },
      { method: "eq", args: ["status", "pending"] },
    ]);
  });

  test("만료된 요청은 pending 일 때만 expired 로 바꾼다", async () => {
    kit.row = { ...PENDING_ROW, expires_at: "2026-11-29T00:00:00.000Z" };
    reset();
    await callNew({ query: OK_QUERY });

    expect(queries()[1]?.calls).toEqual([
      { method: "update", args: [{ status: "expired" }] },
      { method: "eq", args: ["id", "row-1"] },
      { method: "eq", args: ["status", "pending"] },
    ]);
    expect(kit.fetchAuthResult).not.toHaveBeenCalled();
  });

  test("NICE 조회가 실패하면 failed 와 오류 문구(500자까지)를 남긴다", async () => {
    kit.fetchAuthResult.mockRejectedValue(new Error("x".repeat(600)));
    await callNew({ query: OK_QUERY });

    expect(queries()[1]?.calls[0]).toEqual({
      method: "update",
      args: [
        {
          status: "failed",
          web_transaction_id: "wtx-1",
          error_message: "x".repeat(500),
        },
      ],
    });
  });

  test("GET, POST 외 메서드는 405 이고 Allow 는 GET, POST 다", async () => {
    const response = await app.request("/api/nice-identity-callback", {
      method: "PUT",
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
  });

  test("HEAD 는 값이 맞아도 NICE 를 부르지 않고 행을 건드리지 않은 채 405 다", async () => {
    kit.row = PENDING_ROW;
    reset();
    const response = await app.request(
      "/api/nice-identity-callback?rid=rid-1&web_transaction_id=wtx-1",
      { method: "HEAD" },
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
    expect(kit.fetchAuthResult).not.toHaveBeenCalled();
    expect(queries()).toEqual([]);
  });
});
