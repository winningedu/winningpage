// POST /api/create-service-ticket. 서비스 입장권(SSO 티켓) 발급과 이용 거부 응답.
// 오류는 problem 바디(detail 에 옛 문구), 성공은 ok 필드 없는 리소스다.

import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => {
  process.env.GOAL_SERVICE_URL = "https://goal.example.com";
  return { db: null as unknown };
});

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { createServiceTicket } from "#api/_routes/account/create-service-ticket.js";

function setup(
  options: {
    denyReason?: string;
    qaIds?: string[];
    insertError?: boolean;
    signedIn?: boolean;
    allowed?: boolean;
    programReason?: string;
  } = {},
) {
  const db = createFakeDb({
    tables: {
      qa_accounts: (options.qaIds ?? []).map((profile_id) => ({ profile_id })),
    },
    rpcs: {
      fn_tenant_usage_state: () => [
        {
          allowed: options.allowed ?? false,
          deny_reason: options.denyReason ?? null,
          month_used: 0,
          month_limit: null,
          month_remaining: null,
          term_used: 0,
          term_limit: null,
          term_remaining: null,
          month_resets_on: "2026-12-01",
          term_resets_on: null,
        },
      ],
      fn_program_access_state: () => [
        {
          allowed: options.allowed ?? false,
          program_key: "target",
          reason: options.programReason ?? null,
          expires_at: null,
        },
      ],
    },
  });
  const supabase = createFakeSupabase(db);
  const baseFrom = supabase.from;
  const inserts: { table: string; row: unknown }[] = [];
  supabase.from = (table: string) =>
    Object.assign(baseFrom(table), {
      in: () => baseFrom(table),
      insert: async (row: unknown) => {
        inserts.push({ table, row });
        return {
          error: options.insertError ? { message: "insert failed" } : null,
        };
      },
    });
  Object.assign(supabase.auth, {
    getUser: async () =>
      options.signedIn === false
        ? { data: { user: null }, error: { message: "bad token" } }
        : {
            data: {
              user: {
                id: "me",
                email: "me@example.com",
                user_metadata: { name: "홍길동" },
              },
            },
            error: null,
          },
  });
  state.db = supabase;
  return { inserts };
}

const app = createRootApp().route(
  "/api/create-service-ticket",
  createServiceTicket,
);

const post = async (
  body: unknown,
  headers: Record<string, string> = { authorization: "Bearer t" },
) => {
  const res = await app.request("/api/create-service-ticket", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  vi.stubEnv("SSO_SECRET", "x".repeat(40));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("create-service-ticket 수행평가", () => {
  test("suhaeng 은 인증 없이도 인앱 경로를 200 으로 안내하고 ok 필드가 없다", async () => {
    const { status, body } = await post({ service_key: "suhaeng" }, {});
    expect(status).toBe(200);
    expect(body).toEqual({
      service_key: "suhaeng",
      redirect_url: "/app/performance",
    });
  });
});

describe("create-service-ticket 입력과 설정", () => {
  test.each([
    ["모르는 service_key", { service_key: "nope" }],
    ["service_key 없음", {}],
  ])("%s 는 400 UNKNOWN_SERVICE 와 옛 문구다", async (_name, input) => {
    const { status, body } = await post(input, {});
    expect(status).toBe(400);
    expect(body).toMatchObject({
      status: 400,
      detail: "알 수 없는 서비스입니다.",
      code: "UNKNOWN_SERVICE",
    });
    expect(body).not.toHaveProperty("ok");
  });
});

describe("create-service-ticket 환경 설정 누락", () => {
  test("target_url 이 없는 서비스는 500 과 서비스 이름이 든 옛 문구다", async () => {
    const { status, body } = await post({ service_key: "diagnose" });
    expect(status).toBe(500);
    expect(body).toMatchObject({
      status: 500,
      detail: "학습진단 서비스 target_url 환경변수가 필요합니다.",
      code: "INTERNAL_ERROR",
    });
  });

  test.each([
    ["없음", ""],
    ["32자 미만", "x".repeat(31)],
  ])("SSO_SECRET 이 %s 이면 인증보다 먼저 500 이다", async (_name, secret) => {
    vi.stubEnv("SSO_SECRET", secret);
    const { status, body } = await post({ service_key: "goal" }, {});
    expect(status).toBe(500);
    expect(body).toMatchObject({
      detail: "SSO_SECRET 환경변수가 필요합니다. 32자 이상으로 설정해주세요.",
      code: "INTERNAL_ERROR",
    });
  });
});

describe("create-service-ticket 인증", () => {
  test("토큰이 무효면 401 UNAUTHENTICATED 와 결제 안내 문구다", async () => {
    setup({ signedIn: false });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(401);
    expect(body).toMatchObject({
      status: 401,
      detail: "유료결제이후 이용해주세요!",
      code: "UNAUTHENTICATED",
    });
  });

  test("토큰이 없어도 401 이다", async () => {
    setup();
    const { status, body } = await post({ service_key: "goal" }, {});
    expect(status).toBe(401);
    expect(body).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("create-service-ticket 이용 거부", () => {
  test("스쿨멘토 거부는 403 detail 에 tenantReason 을 더한다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    setup({ denyReason: "catch_all" });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(403);
    expect(body).toMatchObject({
      status: 403,
      detail: "유료결제이후 이용해주세요!",
      tenantReason: "catch_all",
      code: "FORBIDDEN",
    });
  });

  test("위닝 거부는 tenantReason 이 없다", async () => {
    vi.stubEnv("SITE", "winning");
    setup({ denyReason: "catch_all" });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(403);
    expect(body).toMatchObject({
      detail: "유료결제이후 이용해주세요!",
      code: "FORBIDDEN",
    });
    expect(body).not.toHaveProperty("tenantReason");
  });

  test("기간 만료는 재결제 안내 문구다", async () => {
    vi.stubEnv("SITE", "winning");
    setup({ programReason: "period_expired" });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(403);
    expect(body).toMatchObject({
      detail:
        "이용 기간이 만료되었습니다. 계속 이용하시려면 재결제(재구매)해 주세요.",
      code: "FORBIDDEN",
    });
  });

  test("QA 계정은 이용권 판정보다 먼저 막혀 입장권을 받지 못한다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { inserts } = setup({ denyReason: "catch_all", qaIds: ["me"] });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(403);
    expect(body).toMatchObject({
      detail: "QA 계정이라 이 기능은 작동하지 않아요.",
      code: "QA_ACCOUNT_RESTRICTED",
    });
    expect(inserts).toEqual([]);
  });
});

describe("create-service-ticket 입장권 발급", () => {
  test("허용되면 서명된 티켓과 저장 행, 목적지 주소를 200 으로 준다", async () => {
    vi.stubEnv("SITE", "winning");
    const { inserts } = setup({ allowed: true });
    const { status, body } = await post({ service_key: "goal" });

    expect(status).toBe(200);
    expect(body).not.toHaveProperty("ok");
    expect(body.service_key).toBe("goal");

    const url = new URL(body.redirect_url);
    expect(url.origin).toBe("https://goal.example.com");
    const ticket = url.searchParams.get("sso_ticket") ?? "";
    const [header, payloadPart, signature] = ticket.split(".");
    expect(
      JSON.parse(Buffer.from(header ?? "", "base64url").toString()),
    ).toEqual({ alg: "HS256", typ: "JWT" });
    expect(signature).toBe(
      crypto
        .createHmac("sha256", "x".repeat(40))
        .update(`${header}.${payloadPart}`)
        .digest("base64url"),
    );

    const payload = JSON.parse(
      Buffer.from(payloadPart ?? "", "base64url").toString(),
    );
    expect(payload).toMatchObject({
      nonce: payload.ticket_id,
      winning_user_id: "me",
      profile_id: "me",
      service_key: "goal",
      user_name: "홍길동",
      student_name: "홍길동",
      expires_at: body.expires_at,
    });
    expect(Date.parse(payload.expires_at) - Date.parse(payload.issued_at)).toBe(
      180_000,
    );

    expect(inserts).toEqual([
      {
        table: "sso_tickets",
        row: {
          ticket_id: payload.ticket_id,
          ticket_hash: crypto.createHash("sha256").update(ticket).digest("hex"),
          service_key: "goal",
          winning_user_id: "me",
          user_name: "홍길동",
          issued_at: payload.issued_at,
          expires_at: payload.expires_at,
        },
      },
    ]);
  });
});

describe("create-service-ticket 저장 실패와 메서드", () => {
  test("sso_tickets 저장이 실패하면 티켓을 주지 않고 500 이다", async () => {
    vi.stubEnv("SITE", "winning");
    setup({ allowed: true, insertError: true });
    const { status, body } = await post({ service_key: "goal" });
    expect(status).toBe(500);
    expect(body).toMatchObject({
      detail:
        "sso_tickets 테이블이 없거나 저장 권한이 없습니다. 추가 SQL 적용이 필요합니다.",
      code: "INTERNAL_ERROR",
    });
    expect(body).not.toHaveProperty("redirect_url");
  });

  test("POST 외 메서드는 Allow 가 있는 405 다", async () => {
    const res = await app.request("/api/create-service-ticket", {
      method: "GET",
    });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});
