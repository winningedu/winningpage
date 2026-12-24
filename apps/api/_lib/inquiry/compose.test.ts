import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadGrowthReports: vi.fn(),
  loadMemberTimeZone: vi.fn(),
}));

vi.mock("#api/_lib/inquiry/db.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/db.js")>()),
  loadGrowthReports: mocks.loadGrowthReports,
  loadPendingDeepPlanItems: vi.fn(async () => []),
}));
vi.mock("#api/_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: mocks.loadMemberTimeZone,
}));

import {
  loadHandoffView,
  readInquiryAccess,
  readInquiryQuota,
} from "#api/_lib/inquiry/compose.js";

const row = (over: Record<string, unknown> = {}) => ({
  allowed: true,
  deny_reason: null,
  month_used: 0,
  month_limit: null,
  month_remaining: null,
  term_used: 0,
  term_limit: null,
  term_remaining: null,
  month_resets_on: "2026-12-01",
  term_resets_on: null,
  ...over,
});

function fakeDb(tenant: Record<string, unknown>) {
  const rpc = vi.fn(async (name: string) => ({
    data: name === "fn_tenant_usage_state" ? [tenant] : null,
    error: null,
  }));
  return { db: { rpc } as never, rpc };
}

afterEach(() => vi.unstubAllEnvs());

describe("readInquiryAccess", () => {
  it("스쿨멘토 진입 거부는 tenantReason 을 준다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { db } = fakeDb(row({ allowed: false, deny_reason: "catch_all" }));
    expect(await readInquiryAccess(db, "u1")).toEqual({
      allowed: false,
      tenantReason: "catch_all",
    });
  });

  it("스쿨멘토 한도 소진은 진입을 막지 않는다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { db } = fakeDb(row({ allowed: false, deny_reason: "month_cap" }));
    expect(await readInquiryAccess(db, "u1")).toEqual({
      allowed: true,
      tenantReason: null,
    });
  });
});

describe("readInquiryQuota", () => {
  it("스쿨멘토는 기관 한도에서 읽고 capReason 을 준다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { db, rpc } = fakeDb(
      row({
        allowed: false,
        deny_reason: "month_cap",
        month_limit: 2,
        month_remaining: 0,
        month_used: 2,
      }),
    );
    expect(await readInquiryQuota(db, "u1")).toMatchObject({
      quotaRemaining: 0,
      quotaTotal: 2,
      planEndsAt: "2026-12-01",
      capReason: "month_cap",
    });
    expect(rpc).toHaveBeenCalledWith("fn_tenant_usage_state", {
      p_profile: "u1",
      p_program_key: "inquiry",
    });
  });

  it("스쿨멘토에서 읽기에 실패하면 무제한(null)으로 접는다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = {
      rpc: async () => ({ data: null, error: { message: "boom" } }),
    } as never;
    expect(await readInquiryQuota(db, "u1")).toMatchObject({
      quotaRemaining: null,
    });
  });
});

describe("loadHandoffView", () => {
  const REPORT = {
    id: "g1",
    status: "completed",
    issued_at: "2026-04-06T00:00:00.000Z",
    narrative_theme: null,
    grade_subthemes: [],
    stage: "flower",
    axis_scores: [],
    signals: null,
  };
  const view = (nowIso: string) =>
    loadHandoffView({} as never, "u1", { grade: "고2", target: null, nowIso });

  it("오래됨 경계는 회원 시간대의 6개월 뒤 하루 시작이다", async () => {
    mocks.loadGrowthReports.mockResolvedValue([REPORT]);
    mocks.loadMemberTimeZone.mockResolvedValue("Asia/Seoul");
    expect((await view("2026-10-05T15:00:00.000Z"))?.stale).toBe(false);
    expect((await view("2026-10-05T15:00:01.000Z"))?.stale).toBe(true);
    expect(mocks.loadMemberTimeZone).toHaveBeenCalledWith({}, "u1");
  });

  it("회원 시간대가 올바르지 않으면 던진다", async () => {
    mocks.loadGrowthReports.mockResolvedValue([REPORT]);
    mocks.loadMemberTimeZone.mockResolvedValue("KST");
    await expect(view("2026-10-06T00:00:00.000Z")).rejects.toThrow();
  });
});
