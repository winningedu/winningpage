// /api/admin/settlements 계약 검증. 일일 정산 목록, 마감, 월별 정산, 미마감 배지(REV-06, REV-07, REV-01#2).
// 날짜는 app_settings.settlement_time_zone 에 저장한 플랫폼 시간대로 자른 달력 날짜다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const daily = { app, path: "/api/admin/settlements/daily" };
const monthly = { app, path: "/api/admin/settlements/monthly" };
const badge = { app, path: "/api/admin/settlements/badge" };
const close = { app, path: "/api/admin/settlements/daily/:date/close" };

// 테스트용 시간대 이름. 값은 데이터(app_settings)에서 오고 코드는 이름을 모른다.
const ZONE = "Pacific/Auckland";

const day = (patch: Record<string, unknown> = {}) => ({
  settlement_date: "2026-12-01",
  sale_amount: 20000,
  discount_amount: 2000,
  paid_amount: 18000,
  refund_amount: 5000,
  net_amount: 13000,
  closed_at: null,
  ...patch,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};

function setup(permissions: { resource_key: string; level: string }[]) {
  kit.admin = createAdminFake({ permissions, tables, rpcs });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const view = (key: string) => [{ resource_key: key, level: "view" }];
const edit = (key: string) => [{ resource_key: key, level: "edit" }];

beforeEach(() => {
  tables = { app_settings: () => ({ data: { value: ZONE }, error: null }) };
  rpcs = { fn_settlement_days: () => ({ data: [], error: null }) };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/settlements/daily", () => {
  test("저장된 시간대로 자른 일자별 합계를 최근 날짜부터 상태와 함께 돌려준다", async () => {
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-11-30" }),
        day({ closed_at: "2026-12-02T01:00:00Z" }),
      ],
      error: null,
    });
    const admin = setup(view("dailySettlement"));
    const r = await callRoute(daily);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          ...day({ closed_at: "2026-12-02T01:00:00Z" }),
          status: "closed",
          closable: false,
        },
        {
          ...day({ settlement_date: "2026-11-30" }),
          status: "open",
          closable: true,
        },
      ],
    });
    expect(admin.rpcCalls).toEqual([
      {
        name: "fn_settlement_days",
        args: { p_tz: ZONE, p_from: null, p_to: null },
      },
    ]);
  });

  test("플랫폼 시간대 설정이 없으면 기본값 없이 코드가 있는 problem 으로 답하고 합계를 읽지 않는다", async () => {
    tables.app_settings = () => ({ data: null, error: null });
    const admin = setup(view("dailySettlement"));
    const r = await callRoute(daily);
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "SETTLEMENT_TIME_ZONE_MISSING" });
    expect(admin.rpcCalls).toEqual([]);
  });

  test("조회 기간을 함수 인자로 넘기고 상태 필터로 마감완료나 미마감 줄만 돌려준다", async () => {
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-11-30" }),
        day({ closed_at: "2026-12-02T01:00:00Z" }),
      ],
      error: null,
    });
    const admin = setup(view("dailySettlement"));
    const r = await callRoute(daily, {
      query: { from: "2026-11-01", to: "2026-12-01", status: "closed" },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          ...day({ closed_at: "2026-12-02T01:00:00Z" }),
          status: "closed",
          closable: false,
        },
      ],
    });
    expect(admin.rpcCalls[0]?.args).toEqual({
      p_tz: ZONE,
      p_from: "2026-11-01",
      p_to: "2026-12-01",
    });
  });

  test("날짜 형식이 아닌 기간과 모르는 상태는 400 으로 막는다", async () => {
    setup(view("dailySettlement"));
    const r = await callRoute(daily, { query: { from: "2026-13-01" } });
    expect(r.status).toBe(400);
    const s = await callRoute(daily, { query: { status: "done" } });
    expect(s.status).toBe(400);
  });

  test("플랫폼 시간대의 오늘 줄은 미마감이되 마감 처리할 수 없고 지난 줄만 마감할 수 있다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // UTC 로는 12월 2일 11시지만 테스트 시간대(UTC+13)로는 12월 3일이다.
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-12-03" }),
        day({ settlement_date: "2026-12-02" }),
      ],
      error: null,
    });
    setup(view("dailySettlement"));
    const r = await callRoute(daily, { query: { status: "open" } });
    vi.useRealTimers();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          ...day({ settlement_date: "2026-12-03" }),
          status: "open",
          closable: false,
        },
        {
          ...day({ settlement_date: "2026-12-02" }),
          status: "open",
          closable: true,
        },
      ],
    });
  });
});

describe("POST /api/admin/settlements/daily/:date/close", () => {
  const closed = day({ closed_at: "2026-12-02T01:00:00Z" });

  test("편집 권한이 있으면 그 날을 마감하고 찍어 둔 합계를 마감완료로 돌려준다", async () => {
    // RETURNS TABLE 함수라 PostgREST 는 한 줄짜리 배열로 돌려준다.
    rpcs.fn_close_settlement = () => ({ data: [closed], error: null });
    const admin = setup(edit("dailySettlement"));
    const r = await callRoute(close, {
      method: "POST",
      query: { date: "2026-12-01" },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ...closed, status: "closed", closable: false });
    expect(admin.rpcCalls).toEqual([
      {
        name: "fn_close_settlement",
        args: { p_tz: ZONE, p_date: "2026-12-01", p_admin: "admin-1" },
      },
    ]);
  });

  test("조회 권한만 있으면 403 이고 마감 함수를 부르지 않는다", async () => {
    const admin = setup(view("dailySettlement"));
    const r = await callRoute(close, {
      method: "POST",
      query: { date: "2026-12-01" },
    });
    expect(r.status).toBe(403);
    expect(admin.rpcCalls).toEqual([]);
  });

  test("이미 마감된 날은 409 SETTLEMENT_ALREADY_CLOSED 로 답한다", async () => {
    rpcs.fn_close_settlement = () => ({
      data: null,
      error: { code: "23505", message: "duplicate key" },
    });
    setup(edit("dailySettlement"));
    const r = await callRoute(close, {
      method: "POST",
      query: { date: "2026-12-01" },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "SETTLEMENT_ALREADY_CLOSED" });
  });

  test("오늘이나 앞날은 409 SETTLEMENT_NOT_CLOSABLE 로 답한다", async () => {
    rpcs.fn_close_settlement = () => ({
      data: null,
      error: { code: "WC140", message: "not closable" },
    });
    setup(edit("dailySettlement"));
    const r = await callRoute(close, {
      method: "POST",
      query: { date: "2026-12-01" },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "SETTLEMENT_NOT_CLOSABLE" });
  });

  test("날짜 형식이 아니면 400 이다", async () => {
    setup(edit("dailySettlement"));
    const r = await callRoute(close, {
      method: "POST",
      query: { date: "2026-02-30" },
    });
    expect(r.status).toBe(400);
  });
});

describe("GET /api/admin/settlements/badge", () => {
  test("플랫폼 시간대의 어제까지 항목이 있고 마감되지 않은 날 수를 센다(오늘은 세지 않는다)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 테스트 시간대(UTC+13)로 12월 3일이다.
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-12-02" }),
        day({
          settlement_date: "2026-12-01",
          closed_at: "2026-12-02T01:00:00Z",
        }),
        day({ settlement_date: "2026-11-30" }),
      ],
      error: null,
    });
    const admin = setup(view("dailySettlement"));
    const r = await callRoute(badge);
    vi.useRealTimers();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ open: 2 });
    expect(admin.rpcCalls[0]?.args).toEqual({
      p_tz: ZONE,
      p_from: null,
      p_to: "2026-12-02",
    });
  });
});

describe("미마감 필터와 메뉴 배지의 건수(REV-06#4, REV-01#2)", () => {
  test("상태를 미마감만 걸고 기간을 거르지 않으면 줄 수가 배지 숫자와 같고 오늘 줄이 있으면 하나 많다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 테스트 시간대(UTC+13)로 12월 3일이다.
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    const closedAt = "2026-12-02T01:00:00Z";
    const withoutToday = [
      day({ settlement_date: "2026-12-02" }),
      day({ settlement_date: "2026-12-01", closed_at: closedAt }),
      day({ settlement_date: "2026-11-30" }),
    ];
    const countFor = async (rows: ReturnType<typeof day>[]) => {
      rpcs.fn_settlement_days = (args) => ({
        data: rows.filter(
          (row) => !args.p_to || row.settlement_date <= args.p_to,
        ),
        error: null,
      });
      setup(view("dailySettlement"));
      const list = await callRoute(daily, { query: { status: "open" } });
      const badgeResult = await callRoute(badge);
      return {
        rows: (list.body as { items: unknown[] }).items.length,
        badge: (badgeResult.body as { open: number }).open,
      };
    };
    const quiet = await countFor(withoutToday);
    const busy = await countFor([
      day({ settlement_date: "2026-12-03" }),
      ...withoutToday,
    ]);
    vi.useRealTimers();
    expect(quiet).toEqual({ rows: 2, badge: 2 });
    expect(busy).toEqual({ rows: 3, badge: 2 });
  });
});

describe("GET /api/admin/settlements/monthly", () => {
  const MONTH_DONE = "월 정산 마감 완료";
  const MONTH_PENDING = "월말 정산 마감 예정";

  test("일일 정산 값을 달마다 더해 최근 달부터 돌려주고 마감 상태를 비고로 단다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 테스트 시간대(UTC+13)로 12월 3일이라 이번 달은 2026-12 다.
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-11-30" }),
        day({
          settlement_date: "2026-12-01",
          closed_at: "2026-12-02T01:00:00Z",
        }),
        day({
          settlement_date: "2026-11-02",
          refund_amount: 0,
          net_amount: 18000,
        }),
      ],
      error: null,
    });
    const admin = setup(view("monthlySettlement"));
    const r = await callRoute(monthly);
    vi.useRealTimers();
    expect(r.status).toBe(200);
    // 이번 달(12월)은 마감한 날뿐이어도 아직 끝나지 않아 예정이고, 11월은 미마감 날이 남아 예정이다.
    expect(r.body).toEqual({
      items: [
        {
          settlement_month: "2026-12",
          sale_amount: 20000,
          discount_amount: 2000,
          paid_amount: 18000,
          refund_amount: 5000,
          net_amount: 13000,
          note: MONTH_PENDING,
        },
        {
          settlement_month: "2026-11",
          sale_amount: 40000,
          discount_amount: 4000,
          paid_amount: 36000,
          refund_amount: 5000,
          net_amount: 31000,
          note: MONTH_PENDING,
        },
      ],
    });
    expect(admin.rpcCalls[0]?.args).toEqual({
      p_tz: ZONE,
      p_from: null,
      p_to: null,
    });
  });

  test("이번 달 전의 달은 줄이 모두 마감완료일 때만 월 정산 마감 완료로 적는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
    const closedAt = "2026-12-02T01:00:00Z";
    rpcs.fn_settlement_days = () => ({
      data: [
        day({ settlement_date: "2026-10-05", closed_at: closedAt }),
        day({ settlement_date: "2026-10-06", closed_at: closedAt }),
        day({ settlement_date: "2026-11-05", closed_at: closedAt }),
        day({ settlement_date: "2026-11-06" }),
      ],
      error: null,
    });
    setup(view("monthlySettlement"));
    const r = await callRoute(monthly);
    vi.useRealTimers();
    const notes = (
      r.body as { items: { settlement_month: string; note: string }[] }
    ).items.map((item) => [item.settlement_month, item.note]);
    expect(notes).toEqual([
      ["2026-11", MONTH_PENDING],
      ["2026-10", MONTH_DONE],
    ]);
  });

  test("이번 달은 UTC 가 아니라 저장된 시간대로 자른다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // UTC 로는 11월 30일, 테스트 시간대(UTC+13)로는 12월 1일이다.
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    rpcs.fn_settlement_days = () => ({
      data: [
        day({
          settlement_date: "2026-11-05",
          closed_at: "2026-11-06T01:00:00Z",
        }),
      ],
      error: null,
    });
    setup(view("monthlySettlement"));
    const r = await callRoute(monthly);
    vi.useRealTimers();
    expect(r.body).toMatchObject({
      items: [{ settlement_month: "2026-11", note: MONTH_DONE }],
    });
  });

  test("줄이 없는 달은 목록에 줄이 없다", async () => {
    rpcs.fn_settlement_days = () => ({
      data: [day({ settlement_date: "2026-11-05" })],
      error: null,
    });
    setup(view("monthlySettlement"));
    const r = await callRoute(monthly);
    expect(
      (r.body as { items: { settlement_month: string }[] }).items.map(
        (item) => item.settlement_month,
      ),
    ).toEqual(["2026-11"]);
  });

  test("일일 정산 권한만으로는 월별 정산을 볼 수 없다", async () => {
    setup(view("dailySettlement"));
    const r = await callRoute(monthly);
    expect(r.status).toBe(403);
  });
});
