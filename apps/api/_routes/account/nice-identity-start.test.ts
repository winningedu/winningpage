// POST /api/nice-identity-start 계약 검증. NICE 표준창 URL 을 발급하고 pending 행을 남긴다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callsOf,
  createRecorder,
  type Query,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  issueAuthUrl: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (name: string) =>
    name === "NICE_RETURN_URL"
      ? "https://example.test/api/nice-identity-callback"
      : "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/niceIdentity.js", () => ({
  REQUEST_TTL_SECONDS: 600,
  SVC_TYPE_MOBILE: "M",
  generateRequestNo: () => "WEreq1",
  issueAuthUrl: kit.issueAuthUrl,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { niceIdentityStart } from "#api/_routes/account/nice-identity-start.js";

const app = createRootApp().route(
  "/api/nice-identity-start",
  niceIdentityStart,
);

interface Setup {
  count?: number;
  countError?: unknown;
  insertError?: unknown;
  getUser?: () => Promise<{
    data: { user: { id: string } | null };
    error: unknown;
  }>;
}

function useDb(setup: Setup = {}) {
  const respond: Respond = (query: Query) => {
    if (callsOf(query, "insert").length > 0) {
      return { data: null, error: setup.insertError ?? null };
    }
    return { count: setup.count ?? 0, error: setup.countError ?? null };
  };
  const recorder = createRecorder({ identity_verifications: respond });
  const admin = {
    ...recorder,
    auth: {
      getUser:
        setup.getUser ??
        (async () => ({ data: { user: null }, error: new Error("no user") })),
    },
  };
  kit.admin = admin;
  return recorder;
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return app.request("/api/nice-identity-start", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.50",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function inserted(recorder: ReturnType<typeof useDb>) {
  const query = recorder.queries.find(
    (item) => callsOf(item, "insert").length > 0,
  );
  return query ? argsOf(query, "insert")?.[0] : undefined;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  kit.issueAuthUrl.mockReset();
  kit.issueAuthUrl.mockResolvedValue({
    authUrl: "https://nice.test/auth?x=1",
    requestNo: "WEreq1",
    transactionId: "tx-1",
    ticket: "ticket-1",
    iterators: 5,
  });
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/nice-identity-start", () => {
  test("x-forwarded-for 가 없으면 400 client_ip_missing 이고 DB 와 NICE 를 부르지 않는다", async () => {
    const recorder = useDb({});
    const response = await post({}, { "x-forwarded-for": "" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      status: 400,
      code: "client_ip_missing",
      detail: "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(recorder.queries).toEqual([]);
    expect(kit.issueAuthUrl).not.toHaveBeenCalled();
  });

  test("토큰 없이도 표준창 URL 을 돌려주고 user_id null 의 pending 행을 남긴다(ok 필드 없음)", async () => {
    const recorder = useDb();

    const response = await post(
      {},
      { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      auth_url: "https://nice.test/auth?x=1",
      request_id: "WEreq1",
      expires_in: 600,
    });
    expect(inserted(recorder)).toMatchObject({
      request_id: "WEreq1",
      user_id: null,
      purpose: "signup",
      status: "pending",
      transaction_id: "tx-1",
      request_ip: "203.0.113.7",
    });
  });

  test.each([
    ["under14_guardian", "under14_guardian"],
    ["phone_change", "phone_change"],
    ["admin", "signup"],
    [42, "signup"],
  ])("purpose %s 는 %s 로 저장한다", async (purpose, saved) => {
    const recorder = useDb();

    const response = await post({ purpose });

    expect(response.status).toBe(200);
    expect(inserted(recorder)).toMatchObject({ purpose: saved });
  });

  test("유효한 토큰이면 user_id 를 붙인다", async () => {
    const recorder = useDb({
      getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
    });

    await post({}, { authorization: "Bearer good-token" });

    expect(inserted(recorder)).toMatchObject({ user_id: "user-1" });
  });

  test("토큰 조회가 오류를 돌려줘도 user_id null 로 진행한다", async () => {
    const recorder = useDb();

    const response = await post({}, { authorization: "Bearer bad-token" });

    expect(response.status).toBe(200);
    expect(inserted(recorder)).toMatchObject({ user_id: null });
  });

  test("return_url 은 서버 환경변수에 rid 를 붙인 값만 쓴다", async () => {
    useDb();

    await post({ returnUrl: "https://evil.test/" });

    expect(kit.issueAuthUrl).toHaveBeenCalledWith({
      requestNo: "WEreq1",
      returnUrl: "https://example.test/api/nice-identity-callback?rid=WEreq1",
      svcTypes: ["M"],
    });
  });

  test("같은 IP 로 한 시간에 10건이면 429 rate_limited 이고 NICE 를 부르지 않는다", async () => {
    const recorder = useDb({ count: 10 });

    const response = await post({}, { "x-forwarded-for": "203.0.113.7" });
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(body).toMatchObject({
      code: "rate_limited",
      detail: "본인확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(kit.issueAuthUrl).not.toHaveBeenCalled();
    expect(inserted(recorder)).toBeUndefined();
  });

  test("횟수 조회가 9건이면 통과한다", async () => {
    useDb({ count: 9 });

    expect((await post({})).status).toBe(200);
  });

  test.each([
    [
      "환경변수 누락",
      new Error("NICE_RETURN_URL 환경변수가 필요합니다."),
      "server_misconfigured",
      "문제가 계속되면",
    ],
    [
      "NICE 거절",
      Object.assign(new Error("rejected"), { niceResultCode: "2100" }),
      "vendor_rejected",
      "문제가 계속되면",
    ],
    [
      "NICE 연결 실패",
      new Error("ECONNRESET"),
      "vendor_unavailable",
      "잠시 후 다시 시도해 주세요.",
    ],
  ])("%s 는 500 %s", async (_name, error, code, detailPart) => {
    useDb();
    kit.issueAuthUrl.mockRejectedValue(error);

    const response = await post({});
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.code).toBe(code);
    expect(body.detail).toContain(detailPart);
  });

  test("행 저장이 실패하면 500 vendor_unavailable", async () => {
    useDb({ insertError: new Error("insert failed") });

    const response = await post({});

    expect(response.status).toBe(500);
    expect((await response.json()).code).toBe("vendor_unavailable");
  });

  test("POST 외 메서드는 405 Allow: POST", async () => {
    const response = await app.request("/api/nice-identity-start");

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

describe("토큰 조회와 IP 횟수 조회", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  test("서로 기다리지 않고 같이 시작한다", async () => {
    const user = deferred<{ data: { user: { id: string } }; error: null }>();
    const getUser = vi.fn(() => user.promise);
    const recorder = useDb({ getUser });

    const pending = post({}, { authorization: "Bearer good-token" });
    await vi.waitFor(() => {
      expect(getUser).toHaveBeenCalledTimes(1);
      expect(recorder.queries.length).toBeGreaterThan(0);
    });
    user.resolve({ data: { user: { id: "user-1" } }, error: null });

    expect((await pending).status).toBe(200);
  });

  test("토큰 조회가 던지면 횟수 조회 오류보다 먼저 500 vendor_unavailable", async () => {
    useDb({
      countError: new Error("count failed"),
      getUser: async () => {
        throw new Error("network");
      },
    });

    const response = await post({}, { authorization: "Bearer good-token" });

    expect(response.status).toBe(500);
    expect((await response.json()).code).toBe("vendor_unavailable");
    expect(kit.issueAuthUrl).not.toHaveBeenCalled();
  });
});
