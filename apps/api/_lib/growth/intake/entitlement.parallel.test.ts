// readEntitlement 위닝 경로: 이용권 판정과 회차 요약 읽기를 함께 시작하고, 회차 요약 실패는 삼킨다.

import { afterEach, describe, expect, it, vi } from "vitest";

const kit = vi.hoisted(() => ({
  order: [] as string[],
  release: null as null | (() => void),
  accessFails: false,
  quotaFails: false,
}));

vi.mock("#api/_lib/serviceAccess.js", () => ({
  SERVICE_CONFIGS: { growth: { service_key: "growth", program_keys: ["g"] } },
  hasPaidServiceAccess: async () => {
    kit.order.push("access:start");
    if (kit.accessFails) throw new Error("access down");
    return { allowed: true, reason: null };
  },
  findProgramAccessRow: async () => {
    kit.order.push("row:start");
    if (kit.quotaFails) throw new Error("quota down");
    return { program_key: "g" };
  },
  readQuotaSnapshot: async (_db: unknown, _user: string, row: unknown) => ({
    quotaTotal: row ? 3 : null,
    quotaUsed: null,
    quotaRemaining: row ? 2 : null,
    planEndsAt: null,
    planLabel: null,
  }),
}));

import { nonPremiumDb } from "#api/_lib/fakeSupabase.testkit.js";
import { readEntitlement } from "#api/_lib/growth/intake/entitlement.js";

afterEach(() => {
  kit.order = [];
  kit.accessFails = false;
  kit.quotaFails = false;
  vi.restoreAllMocks();
});

describe("readEntitlement 위닝", () => {
  it("이용권 판정과 회차 요약 읽기를 함께 시작한다", async () => {
    const result = await readEntitlement(nonPremiumDb() as never, "u1");
    expect([...kit.order].sort()).toEqual(["access:start", "row:start"]);
    expect(result).toMatchObject({
      hasAccess: true,
      quotaTotal: 3,
      quotaRemaining: 2,
    });
  });

  it("회차 요약을 못 읽어도 진입은 막지 않고 정보 없음으로 둔다", async () => {
    kit.quotaFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await readEntitlement(nonPremiumDb() as never, "u1");
    expect(result).toMatchObject({
      hasAccess: true,
      quotaTotal: null,
      quotaRemaining: null,
    });
  });

  it("이용권 판정이 실패하면 그 오류가 그대로 나온다", async () => {
    kit.accessFails = true;
    await expect(
      readEntitlement(nonPremiumDb() as never, "u1"),
    ).rejects.toThrow("access down");
  });
});
