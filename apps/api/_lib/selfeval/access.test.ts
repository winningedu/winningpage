// readSelfevalAccess 와 readSelfevalQuota 가 기관 한도와 개인 이용권 중 무엇을 읽는지 두 사이트로 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findProgramAccessRow: vi.fn(),
  readQuotaSnapshot: vi.fn(),
  readTenantUsage: vi.fn(),
}));
vi.mock("#api/_lib/serviceAccess.js", () => ({
  SERVICE_CONFIGS: { selfeval: { service_key: "selfeval" } },
  hasPaidServiceAccess: async () => ({ allowed: false, reason: "disabled" }),
  findProgramAccessRow: mocks.findProgramAccessRow,
  readQuotaSnapshot: mocks.readQuotaSnapshot,
}));
vi.mock("#api/_lib/tenantUsage.js", () => ({
  readTenantUsage: mocks.readTenantUsage,
  readTenantQuota: () => ({ quotaRemaining: 3 }),
  tenantReasonOf: (reason: string | null) => reason,
}));

import { nonPremiumDb } from "#api/_lib/fakeSupabase.testkit.js";
import {
  hasSelfevalAccess,
  readSelfevalAccess,
  readSelfevalQuota,
} from "#api/_lib/selfeval/access.js";

const db = nonPremiumDb() as never;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findProgramAccessRow.mockResolvedValue({ id: "row" });
  mocks.readQuotaSnapshot.mockImplementation(async (_db, _user, row) => ({
    quotaRemaining: row ? 7 : null,
  }));
});
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["winning", 7],
  ["schoolmentor", 3],
])("SITE=%s", (site, remaining) => {
  beforeEach(() => vi.stubEnv("SITE", site));

  it("진입 판정과 거부 사유를 그대로 돌려준다", async () => {
    expect(await readSelfevalAccess(db, "u")).toEqual({
      allowed: false,
      tenantReason: "disabled",
    });
    expect(await hasSelfevalAccess(db, "u")).toBe(false);
  });

  it("남은 횟수를 사이트에 맞는 곳에서 읽는다", async () => {
    expect(await readSelfevalQuota(db, "u")).toEqual({
      quotaRemaining: remaining,
    });
    expect(mocks.readTenantUsage).toHaveBeenCalledTimes(
      site === "schoolmentor" ? 1 : 0,
    );
  });
});
