import { describe, expect, test } from "vitest";
import { planItemBody } from "#shared/growth/plan-item.js";

const ID = "3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c";
const REF = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

describe("planItemBody", () => {
  test("check 는 itemId 와 boolean done 을 받는다", () => {
    expect(
      planItemBody.parse({ action: "check", itemId: ID, done: true }),
    ).toEqual({ action: "check", itemId: ID, done: true });
    expect(
      planItemBody.safeParse({ action: "check", itemId: ID, done: false })
        .success,
    ).toBe(true);
  });

  test("본문이 객체가 아니거나 알 수 없는 action 이면 거절한다", () => {
    for (const bad of [null, "x", [], { action: "nope", itemId: ID }]) {
      expect(planItemBody.safeParse(bad).success).toBe(false);
    }
  });

  test("itemId 가 UUID 가 아니면 거절한다", () => {
    expect(
      planItemBody.safeParse({ action: "check", itemId: "abc", done: true })
        .success,
    ).toBe(false);
    expect(
      planItemBody.safeParse({ action: "check", done: true }).success,
    ).toBe(false);
  });

  test("check 의 done 이 boolean 이 아니면 거절한다", () => {
    expect(
      planItemBody.safeParse({ action: "check", itemId: ID, done: "true" })
        .success,
    ).toBe(false);
    expect(
      planItemBody.safeParse({ action: "check", itemId: ID }).success,
    ).toBe(false);
  });

  test("set-deadline 은 null 또는 실제 존재하는 YYYY-MM-DD 만 받는다", () => {
    for (const ok of [null, "2026-11-30", "2028-02-29"]) {
      expect(
        planItemBody.safeParse({
          action: "set-deadline",
          itemId: ID,
          deadline: ok,
        }).success,
      ).toBe(true);
    }
    for (const bad of [
      "2026-02-30",
      "2027-02-29",
      "2026-13-01",
      "2026-1-5",
      "20261130",
      "2026-11-30T00:00:00Z",
      "",
      20261130,
    ]) {
      expect(
        planItemBody.safeParse({
          action: "set-deadline",
          itemId: ID,
          deadline: bad,
        }).success,
      ).toBe(false);
    }
    expect(
      planItemBody.safeParse({ action: "set-deadline", itemId: ID }).success,
    ).toBe(false);
  });

  test("program-done 은 HTTP 바디로 받지 않는다", () => {
    expect(
      planItemBody.safeParse({
        action: "program-done",
        itemId: ID,
        program: "deep",
        refId: REF,
      }).success,
    ).toBe(false);
  });
});
