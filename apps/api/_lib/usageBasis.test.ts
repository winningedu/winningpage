// 이용권 판정 모듈의 계약. 두 질문(지금 차감할 곳, 이미 차감한 곳)을 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";
import type { TenantUsageSource } from "#api/_lib/tenantUsage.js";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

const source = { kind: "growth_report", id: "r1" } as const;

function fake(inPeriod: boolean, tables: FakeDb["tables"] = {}) {
  const data = createFakeDb({
    tables,
    rpcs: { fn_premium_in_period: () => inPeriod },
  });
  return { db: createFakeSupabase(data) as never, data };
}

// DB 를 읽으면 던지는 가짜
const untouchable = {
  from: () => {
    throw new Error("읽으면 안 된다");
  },
  rpc: () => {
    throw new Error("읽으면 안 된다");
  },
} as never;

afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["winning", "personal"],
  ["schoolmentor", "tenant"],
  ["", "personal"],
])("SITE=%j", (site, basis) => {
  it("지금 차감할 곳과 이미 차감한 곳을 답한다", async () => {
    vi.stubEnv("SITE", site);
    const { db } = fake(false);
    await expect(readChargeBasis(db, "u")).resolves.toBe(basis);
    await expect(readChargedBasis(db, "u", source)).resolves.toBe(basis);
  });
});

it("스쿨멘토는 DB 를 읽지 않고 tenant 다", async () => {
  vi.stubEnv("SITE", "schoolmentor");
  await expect(readChargeBasis(untouchable, "u")).resolves.toBe("tenant");
  await expect(readChargedBasis(untouchable, "u", source)).resolves.toBe(
    "tenant",
  );
});

describe("위닝 프리미엄", () => {
  beforeEach(() => vi.stubEnv("SITE", "winning"));

  it.each([
    ["기간 안", true, "tenant"],
    ["기간 밖", false, "personal"],
  ])(
    "%s: 센 적이 없으면 두 함수 모두 지금 기준이다",
    async (_n, inPeriod, basis) => {
      const { db, data } = fake(inPeriod);
      await expect(readChargeBasis(db, "u")).resolves.toBe(basis);
      await expect(readChargedBasis(db, "u", source)).resolves.toBe(basis);
      expect(data.rpcCalls[0]).toEqual({
        name: "fn_premium_in_period",
        args: { p_student: "u" },
      });
    },
  );

  const owned = { id: "x1", profile_id: "u" };
  const charged = { ...owned, ledger_id: "L1", ledger_reversed_at: null };
  const personal: [TenantUsageSource["kind"], string, object][] = [
    ["growth_report", "growth_reports", charged],
    ["selfeval_session", "selfeval_sessions", charged],
    ["inquiry_session", "inquiry_sessions", charged],
    [
      "performance_session",
      "performance_credit_ledger",
      { session_id: "x1", profile_id: "u" },
    ],
    ["diagnosis_attempt", "diagnosis_attempts", { ...owned, kind: "free" }],
    ["diagnosis_attempt", "diagnosis_attempts", { ...owned, kind: "credit" }],
  ];

  it.each(personal)(
    "%s 를 개인 이용권으로 센 작업은 기간 안에도 personal 이다",
    async (kind, table, row) => {
      const { db } = fake(true, { [table]: [row as never] });
      await expect(readChargedBasis(db, "u", { kind, id: "x1" })).resolves.toBe(
        "personal",
      );
    },
  );

  it.each(personal)("남의 %s 기록은 보지 않는다", async (kind, table, row) => {
    const { db } = fake(true, {
      [table]: [{ ...row, profile_id: "other" }],
    });
    await expect(readChargedBasis(db, "u", { kind, id: "x1" })).resolves.toBe(
      "tenant",
    );
  });

  it("되돌린 개인 차감은 센 것으로 보지 않는다", async () => {
    const { db } = fake(true, {
      growth_reports: [{ ...charged, ledger_reversed_at: "2026-12-01" }],
    });
    await expect(
      readChargedBasis(db, "u", { kind: "growth_report", id: "x1" }),
    ).resolves.toBe("tenant");
  });

  it.each([
    "performance_session",
    "growth_report",
    "selfeval_session",
    "inquiry_session",
  ] as const)(
    "%s 를 기관에서 센 작업은 기간이 끝나도 tenant 다",
    async (kind) => {
      const { db } = fake(false, {
        tenant_usage_events: [
          { id: "e1", profile_id: "u", source_kind: kind, source_id: "x1" },
        ],
      });
      await expect(readChargedBasis(db, "u", { kind, id: "x1" })).resolves.toBe(
        "tenant",
      );
    },
  );

  it("기관에서 센 학습진단은 기간이 끝나도 tenant 다", async () => {
    const { db } = fake(false, {
      diagnosis_attempts: [{ ...owned, kind: "tenant" }],
    });
    await expect(
      readChargedBasis(db, "u", { kind: "diagnosis_attempt", id: "x1" }),
    ).resolves.toBe("tenant");
  });

  it("기간 판정을 못 읽으면 던진다", async () => {
    const db = createFakeSupabase(
      createFakeDb({
        rpcs: {
          fn_premium_in_period: () => {
            throw new Error("boom");
          },
        },
      }),
    ) as never;
    await expect(readChargeBasis(db, "u")).rejects.toThrow("boom");
    await expect(readChargedBasis(db, "u", source)).rejects.toThrow("boom");
  });

  it.each([
    "performance_session",
    "diagnosis_attempt",
    "growth_report",
    "selfeval_session",
    "inquiry_session",
  ] as const)("%s 의 차감 기록을 못 읽으면 던진다", async (kind) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "limit", "maybeSingle"]) q[m] = () => q;
    // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
    q.then = (ok: (v: unknown) => unknown) =>
      Promise.resolve({ data: null, error: { message: "boom" } }).then(ok);
    const db = { from: () => q } as never;
    await expect(readChargedBasis(db, "u", { kind, id: "x1" })).rejects.toThrow(
      "boom",
    );
  });
});
