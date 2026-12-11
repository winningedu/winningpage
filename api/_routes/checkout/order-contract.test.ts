// GET /api/checkout/order-contract: 주문 읽기 권한은 호출자 토큰(RLS)이 정하고, 이용 기간, 결제자 이름, 동의한 약관은 주문이 보인 뒤 관리자 클라이언트로 읽는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "#api/_lib/checkout/checkout.testkit.js";

interface AdminRead {
  table: string;
  chain: [method: string, args: unknown[]][];
}

const hoisted = vi.hoisted(() => ({
  adminRows: {} as Record<string, { data: unknown; error: Error | null }>,
  adminReads: [] as AdminRead[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createAuthAdmin(),
    from: (table: string) => {
      const read: AdminRead = { table, chain: [] };
      hoisted.adminReads.push(read);
      const result = () =>
        hoisted.adminRows[table] ?? { data: null, error: null };
      const builder: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "is",
        "lte",
        "order",
        "limit",
        "overrideTypes",
      ]) {
        builder[method] = (...args: unknown[]) => {
          read.chain.push([method, args]);
          return builder;
        };
      }
      builder.maybeSingle = async () => result();
      // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
      builder.then = (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown,
      ) => Promise.resolve(result()).then(resolve, reject);
      return builder;
    },
  }),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { orderContract } from "#api/_routes/checkout/order-contract.js";

const app = createRootApp().route(
  "/api/checkout/order-contract",
  orderContract,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?orderId=o1",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/checkout/order-contract${query}`, {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

const ORDER = {
  id: "o1",
  user_id: ME,
  student_profile_id: "s1",
  status: "paid",
  amount: 25000,
  paid_at: "2026-12-07T01:00:00Z",
};

function seed() {
  kit.rows.orders = { data: ORDER, error: null };
  kit.rows.order_items = {
    data: [{ name: "목표관리 1개월" }, { name: "수행평가 1개월" }],
    error: null,
  };
  hoisted.adminRows.profiles = { data: { name: "김학부모" }, error: null };
  hoisted.adminRows.program_access_grants = {
    data: [
      { starts_at: "2026-12-06T15:00:00Z", expires_at: "2027-01-06T15:00:00Z" },
      { starts_at: "2026-12-07T15:00:00Z", expires_at: "2027-01-07T15:00:00Z" },
    ],
    error: null,
  };
  hoisted.adminRows.user_term_agreements = {
    data: [
      {
        agreed_at: "2026-12-07T00:59:00Z",
        terms: {
          version: "Ver11",
          title: "결제 약관",
          content: "제1조 (목적) Ver11 본문",
        },
      },
    ],
    error: null,
  };
}

beforeEach(() => {
  kit.reset();
  hoisted.adminRows = {};
  hoisted.adminReads = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/checkout/order-contract", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", "?orderId=o1", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
    expect(hoisted.adminReads.map((read) => read.table)).toEqual([]);
  });

  test("호출 전 검사: POST 는 405 Allow GET 이고 orderId 가 없으면 400 이다", async () => {
    const post = await call("POST");
    expect(post.status).toBe(405);
    expect(post.res.headers.get("allow")).toBe("GET, HEAD");

    const bad = await call("GET", "");
    expect(bad.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("상품명, 결제 금액과 시각, 이용 기간, 결제자 이름, 동의한 약관 버전과 그 판의 본문을 돌려준다", async () => {
    seed();

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      orderId: "o1",
      productNames: ["목표관리 1개월", "수행평가 1개월"],
      paidAmount: 25000,
      paidAt: "2026-12-07T01:00:00Z",
      usagePeriod: {
        startsAt: "2026-12-06T15:00:00Z",
        expiresAt: "2027-01-07T15:00:00Z",
      },
      payerName: "김학부모",
      // 링크는 최신 약관이 아니라 결제자가 동의한 판의 본문을 보여야 한다(사용자 결정 2026-12-07).
      terms: {
        version: "Ver11",
        title: "결제 약관",
        content: "제1조 (목적) Ver11 본문",
      },
    });
  });

  test("주문과 상품은 호출자 토큰의 클라이언트로 읽는다(RLS 가 읽기 권한을 정한다)", async () => {
    seed();

    await call("GET");

    expect(kit.calls.map((c) => [c.token, c.name])).toEqual([
      [GOOD_TOKEN, "orders"],
      [GOOD_TOKEN, "order_items"],
    ]);
  });

  test("주문이 안 보이면 404 이고 관리자 클라이언트로 아무것도 읽지 않는다", async () => {
    kit.rows.orders = { data: null, error: null };

    const r = await call("GET");

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "ORDER_NOT_FOUND" });
    expect(hoisted.adminReads.map((read) => read.table)).toEqual([]);
  });

  test("관리자 클라이언트 읽기는 이 주문과 결제자로 좁힌다", async () => {
    seed();

    await call("GET");

    const byTable = Object.fromEntries(
      hoisted.adminReads.map((read) => [read.table, read.chain]),
    );
    expect(byTable.profiles).toContainEqual(["eq", ["id", ME]]);
    expect(byTable.program_access_grants).toContainEqual([
      "eq",
      ["order_id", "o1"],
    ]);
    expect(byTable.program_access_grants).toContainEqual([
      "is",
      ["revoked_at", null],
    ]);
    expect(byTable.user_term_agreements).toContainEqual([
      "eq",
      ["user_id", ME],
    ]);
    expect(byTable.user_term_agreements).toContainEqual([
      "eq",
      ["agreed", true],
    ]);
    expect(byTable.user_term_agreements).toContainEqual([
      "eq",
      ["terms.code", "payment_terms"],
    ]);
    // 동의 기록이 가리키는 그 판(terms 행)의 본문을 읽는다. 최신 판으로 가는 경로(route)는 읽지 않는다.
    expect(byTable.user_term_agreements).toContainEqual([
      "select",
      ["agreed_at, terms!inner(version, title, content)"],
    ]);
    // 결제 시각 이전에 동의한 기록만 본다.
    expect(byTable.user_term_agreements).toContainEqual([
      "lte",
      ["agreed_at", ORDER.paid_at],
    ]);
  });

  test("결제자가 아닌 학생에게는 결제 금액을 주지 않는다(학생 금액 비표시 정책)", async () => {
    seed();
    kit.rows.orders = {
      data: { ...ORDER, user_id: "parent-1", student_profile_id: ME },
      error: null,
    };

    const r = await call("GET");

    expect(r.body).toMatchObject({ paidAmount: null });
  });

  test("학생이 결제자이면 결제 금액을 준다", async () => {
    seed();
    kit.rows.orders = {
      data: { ...ORDER, user_id: ME, student_profile_id: ME },
      error: null,
    };

    const r = await call("GET");

    expect(r.body).toMatchObject({ paidAmount: 25000 });
  });

  test("읽지 못한 칸은 null 이고 지어내지 않는다", async () => {
    kit.rows.orders = {
      data: { ...ORDER, status: "waiting_deposit", paid_at: null },
      error: null,
    };
    kit.rows.order_items = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      orderId: "o1",
      productNames: [],
      paidAmount: null,
      paidAt: null,
      usagePeriod: null,
      payerName: null,
      terms: null,
    });
  });

  test("끝이 없는 이용 권한이 섞이면 끝은 null 이다", async () => {
    seed();
    hoisted.adminRows.program_access_grants = {
      data: [
        {
          starts_at: "2026-12-06T15:00:00Z",
          expires_at: "2027-01-06T15:00:00Z",
        },
        { starts_at: "2026-12-07T15:00:00Z", expires_at: null },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.body).toMatchObject({
      usagePeriod: { startsAt: "2026-12-06T15:00:00Z", expiresAt: null },
    });
  });

  test("읽기 오류는 500 이다", async () => {
    seed();
    hoisted.adminRows.profiles = { data: null, error: new Error("db down") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });
});
