import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import { completeCardRefund } from "./refundApi";

const keyOf = (call: number) => {
  const init = mocks.post.mock.calls[call]?.[1] as {
    headers: Record<string, string>;
  };
  return init.headers["Idempotency-Key"];
};

beforeEach(() => mocks.post.mockReset());

describe("completeCardRefund", () => {
  it("환불 건 id 와 Idempotency-Key 를 complete-refund 로 보낸다", async () => {
    mocks.post.mockResolvedValue({ alreadyCompleted: false });

    await completeCardRefund(5);

    expect(mocks.post).toHaveBeenCalledWith(
      "complete-refund",
      expect.objectContaining({
        json: { refundRequestId: 5 },
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
  });

  it("같은 환불을 실패 뒤 다시 보내면 같은 키이고, 성공한 뒤에는 새 키다", async () => {
    mocks.post.mockRejectedValueOnce(
      new ApiError({ status: null, code: "NETWORK", detail: "x" }),
    );
    await expect(completeCardRefund(7)).rejects.toThrow();
    mocks.post.mockResolvedValue({});
    await completeCardRefund(7);
    await completeCardRefund(7);

    expect(keyOf(1)).toBe(keyOf(0));
    expect(keyOf(2)).not.toBe(keyOf(1));
  });
});
