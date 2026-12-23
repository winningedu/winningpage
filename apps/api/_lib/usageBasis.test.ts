// 이용권 판정 모듈의 계약. 두 질문(지금 차감할 곳, 이미 차감한 곳)을 사이트별로 고정한다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

const db = {} as never;
const source = { kind: "growth_report", id: "r1" } as const;

afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["winning", "personal"],
  ["schoolmentor", "tenant"],
  ["", "personal"],
])("SITE=%j", (site, basis) => {
  it("지금 차감할 곳과 이미 차감한 곳을 답한다", async () => {
    vi.stubEnv("SITE", site);
    await expect(readChargeBasis(db, "u")).resolves.toBe(basis);
    await expect(readChargedBasis(db, "u", source)).resolves.toBe(basis);
  });
});
