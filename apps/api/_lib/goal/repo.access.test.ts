import { afterEach, describe, expect, it, vi } from "vitest";
import { hasGoalAccessFor } from "#api/_lib/goal/repo.js";

// 목표관리는 사이트를 직접 묻지 않고 공용 게이트를 거친다. 판정이 바뀌면 여기서 잡는다.
function fakeDb() {
  const rpc = vi.fn(async (name: string) => {
    if (name === "fn_tenant_usage_state")
      return {
        data: [{ allowed: false, deny_reason: "catch_all" }],
        error: null,
      };
    return {
      data: [
        { allowed: true, program_key: "goal", reason: null, expires_at: null },
      ],
      error: null,
    };
  });
  return { db: { rpc } as never, rpc };
}

afterEach(() => vi.unstubAllEnvs());

describe("목표관리 이용권 판정", () => {
  it.each(["winning", ""])(
    "SITE 가 '%s' 이면 개인 이용권으로 판정한다",
    async (site) => {
      vi.stubEnv("SITE", site);
      const { db, rpc } = fakeDb();
      expect(await hasGoalAccessFor(db, "u1")).toBe(true);
      expect(rpc.mock.calls.map((c) => c[0])).not.toContain(
        "fn_tenant_usage_state",
      );
    },
  );

  it("스쿨멘토는 기관 설정으로 판정한다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { db, rpc } = fakeDb();
    expect(await hasGoalAccessFor(db, "u1")).toBe(false);
    expect(rpc.mock.calls.map((c) => c[0])).toContain("fn_tenant_usage_state");
  });
});
