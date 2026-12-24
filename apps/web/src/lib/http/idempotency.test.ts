import { IDEMPOTENCY_KEY_HEADER } from "@winning/shared/http/idempotency.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { idempotencyKey } from "@/lib/http/idempotency";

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
    expect(key.start("a", { x: 1 }).headers).toEqual({
      [IDEMPOTENCY_KEY_HEADER]: "00000000-0000-4000-8000-000000000001",
    });
  });

  test("끝나지 않은 같은 요청을 다시 보내면 같은 키다", () => {
    const key = idempotencyKey();
    const first = key.start("a", { x: 1 }).headers;
    expect(key.start("a", { x: 1 }).headers).toEqual(first);
  });

  test("성공한 뒤의 같은 요청은 새 행동이라 새 키다", () => {
    const key = idempotencyKey();
    const call = key.start("a", { x: 1 });
    const first = call.headers;
    call.done();
    expect(key.start("a", { x: 1 }).headers).not.toEqual(first);
  });

  test("주소나 본문이 바뀌면 새 행동이라 새 키다", () => {
    const key = idempotencyKey();
    const first = key.start("a", { x: 1 }).headers;
    const other = key.start("a", { x: 2 }).headers;
    expect(other).not.toEqual(first);
    expect(key.start("b", { x: 2 }).headers).not.toEqual(other);
  });

  test("A 의 성공은 그 뒤에 시작한 B 의 키를 지우지 않는다", () => {
    const key = idempotencyKey();
    const a = key.start("a", { x: 1 });
    const b = key.start("a", { x: 2 });
    a.done();
    expect(key.start("a", { x: 2 }).headers).toEqual(b.headers);
  });
});
