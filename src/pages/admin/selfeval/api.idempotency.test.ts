// 자기평가 이용권 부여와 복구 쓰기 요청은 Idempotency-Key 를 싣는다(소유자 결정 B4). 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post },
}));

import {
  postSelfevalGrant,
  postSelfevalRecover,
} from "@/pages/admin/selfeval/api";

const keyOf = (call: number): unknown =>
  post.mock.calls[call]?.[1]?.headers?.["Idempotency-Key"];

const fails = () =>
  post.mockReturnValueOnce({ json: () => Promise.reject(new Error("net")) });
const succeeds = (body: unknown = {}) =>
  post.mockReturnValueOnce({ json: () => Promise.resolve(body) });

beforeEach(() => post.mockReset());

describe.each([
  [
    "postSelfevalGrant",
    () => postSelfevalGrant({ profileId: "p-1", sessionQuota: 3 }),
  ],
  ["postSelfevalRecover", () => postSelfevalRecover("s-1")],
])("%s", (_name, send) => {
  test("실패한 같은 요청을 다시 보내면 같은 키, 성공한 뒤에는 새 키다", async () => {
    fails();
    await expect(send()).rejects.toThrow();
    succeeds();
    await send();
    succeeds();
    await send();
    expect(keyOf(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(keyOf(1)).toBe(keyOf(0));
    expect(keyOf(2)).not.toBe(keyOf(1));
  });
});
