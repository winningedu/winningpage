import { beforeEach, describe, expect, test, vi } from "vitest";
import { IDEMPOTENCY_KEY_HEADER } from "../../../shared/http/idempotency.js";
import { idempotencyKey } from "./idempotency";

let n = 0;
beforeEach(() => {
  n = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(
    () =>
      `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}` as `${string}-${string}-${string}-${string}-${string}`,
  );
});

describe("idempotencyKey", () => {
  test("Idempotency-Key 헤더에 crypto.randomUUID() 값을 싣는다", () => {
    const key = idempotencyKey();
    expect(key.headers("a", { x: 1 })).toEqual({
      [IDEMPOTENCY_KEY_HEADER]: "00000000-0000-4000-8000-000000000001",
    });
  });

  test("끝나지 않은 같은 요청을 다시 보내면 같은 키다", () => {
    const key = idempotencyKey();
    const first = key.headers("a", { x: 1 });
    expect(key.headers("a", { x: 1 })).toEqual(first);
  });

  test("성공한 뒤의 같은 요청은 새 행동이라 새 키다", () => {
    const key = idempotencyKey();
    const first = key.headers("a", { x: 1 });
    key.done();
    expect(key.headers("a", { x: 1 })).not.toEqual(first);
  });

  test("주소나 본문이 바뀌면 새 행동이라 새 키다", () => {
    const key = idempotencyKey();
    const first = key.headers("a", { x: 1 });
    const other = key.headers("a", { x: 2 });
    expect(other).not.toEqual(first);
    expect(key.headers("b", { x: 2 })).not.toEqual(other);
  });
});
