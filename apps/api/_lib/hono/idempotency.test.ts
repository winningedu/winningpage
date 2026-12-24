// idempotency() 미들웨어: Idempotency-Key 로 돈, 이용횟수, 쿠폰 POST 를 한 번만 처리한다(소유자 결정 S3).
// DB 함수(fn_idempotency_claim, complete, release)는 같은 규칙의 메모리 가짜로 바꾼다. SQL 동작은 scripts/security-idempotency-keys.spec.sql 이 본다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { validate } from "#api/_lib/hono/validate.js";

interface StoredKey {
  hash: string;
  state: "in_flight" | "done";
  status?: number;
  body?: unknown;
}

const rows = new Map<string, StoredKey>();
const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
let rpcError: { message: string } | null = null;
let completeFailures = 0;

const rowKey = (args: Record<string, unknown>) =>
  `${args.p_user}|${args.p_route}|${args.p_key}`;

const fakeDb = {
  rpc: async (name: string, args: Record<string, unknown>) => {
    rpcCalls.push({ name, args });
    if (rpcError) return { data: null, error: rpcError };
    if (name === "fn_idempotency_complete" && completeFailures > 0) {
      completeFailures -= 1;
      return { data: null, error: { message: "complete down" } };
    }
    const key = rowKey(args);
    const row = rows.get(key);
    if (name === "fn_idempotency_claim") {
      if (!row) {
        rows.set(key, { hash: String(args.p_hash), state: "in_flight" });
        return { data: { state: "claimed" }, error: null };
      }
      if (row.hash !== args.p_hash) {
        return { data: { state: "mismatch" }, error: null };
      }
      if (row.state === "in_flight") {
        return { data: { state: "in_flight" }, error: null };
      }
      return {
        data: { state: "done", status: row.status, body: row.body },
        error: null,
      };
    }
    if (name === "fn_idempotency_complete" && row?.state === "in_flight") {
      rows.set(key, {
        ...row,
        state: "done",
        status: Number(args.p_status),
        body: args.p_body,
      });
    }
    if (name === "fn_idempotency_release" && row?.state === "in_flight") {
      rows.delete(key);
    }
    return { data: null, error: null };
  },
};

const handler = vi.fn();
let release: (() => void) | undefined;

const fakeGuard = userFactory.createMiddleware(async (c, next) => {
  c.set("unhandledMessage", "데모를 처리하지 못했어요.");
  c.set("logLabel", "[demo]");
  c.set("userId", c.req.header("x-user") ?? "user-a");
  c.set("supabaseAdmin", fakeDb as unknown as SupabaseClient);
  await next();
});

const app = createRootApp().route(
  "/api/demo",
  userFactory
    .createApp()
    .post(
      "/",
      fakeGuard,
      idempotency(),
      validate("json", z.object({ amount: z.number() })),
      async (c) => {
        handler();
        if (release)
          await new Promise<void>((resolve) => {
            const done = release;
            release = () => {
              done?.();
              resolve();
            };
          });
        const { amount } = c.req.valid("json");
        if (amount < 0) {
          throw new ProblemError(
            409,
            "잔액이 모자라요.",
            "INSUFFICIENT_CREDIT",
          );
        }
        if (amount === 500) throw new Error("db down");
        return c.json(
          { charged: amount, call: handler.mock.calls.length },
          201,
        );
      },
    )
    .post("/text", fakeGuard, idempotency(), (c) => {
      handler();
      return c.text("ok");
    })
    .post("/other", fakeGuard, idempotency(), (c) => {
      handler();
      return c.json({ other: true });
    }),
);

const send = (
  body: unknown,
  headers: Record<string, string> = { "idempotency-key": "key-1" },
  path = "/api/demo",
) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  rows.clear();
  rpcCalls.length = 0;
  rpcError = null;
  completeFailures = 0;
  release = undefined;
  handler.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("idempotency()", () => {
  test("Idempotency-Key 가 없으면 400 problem 이고 처리하지 않는다", async () => {
    const response = await send({ amount: 1 }, {});
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    expect((await response.json()).code).toBe(
      PROBLEM_CODE.IDEMPOTENCY_KEY_REQUIRED,
    );
    expect(handler).not.toHaveBeenCalled();
    expect(rpcCalls).toEqual([]);
  });

  test("255자를 넘는 키는 같은 400 이다", async () => {
    const response = await send(
      { amount: 1 },
      { "idempotency-key": "k".repeat(256) },
    );
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe(
      PROBLEM_CODE.IDEMPOTENCY_KEY_REQUIRED,
    );
  });

  test("처음 요청은 처리하고 2xx 응답을 저장한다. 같은 키는 저장한 상태 코드와 본문을 돌려주고 다시 처리하지 않는다", async () => {
    const first = await send({ amount: 3 });
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ charged: 3, call: 1 });

    const again = await send({ amount: 3 });
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual({ charged: 3, call: 1 });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rpcCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_complete",
      "fn_idempotency_claim",
    ]);
    expect(rpcCalls[0]?.args).toMatchObject({
      p_user: "user-a",
      p_route: "POST /api/demo",
      p_key: "key-1",
    });
  });

  test("같은 키가 아직 처리 중이면 409 problem 이다", async () => {
    release = () => {};
    const first = send({ amount: 3 });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    const second = await send({ amount: 3 });
    expect(second.status).toBe(409);
    expect((await second.json()).code).toBe(
      PROBLEM_CODE.IDEMPOTENCY_KEY_IN_FLIGHT,
    );
    release();
    expect((await first).status).toBe(201);
  });

  test("같은 키에 다른 본문은 422 problem 이다", async () => {
    await send({ amount: 3 });
    const response = await send({ amount: 4 });
    expect(response.status).toBe(422);
    expect((await response.json()).code).toBe(
      PROBLEM_CODE.IDEMPOTENCY_KEY_MISMATCH,
    );
    expect(handler).toHaveBeenCalledTimes(1);
  });

  test("키는 사용자마다 따로다. 다른 사용자의 같은 키는 그 사용자의 요청으로 처리한다", async () => {
    await send({ amount: 3 });
    const other = await send(
      { amount: 3 },
      { "idempotency-key": "key-1", "x-user": "user-b" },
    );
    expect(await other.json()).toEqual({ charged: 3, call: 2 });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  test("키는 라우트마다 따로다", async () => {
    await send({ amount: 3 });
    const other = await send({ amount: 3 }, undefined, "/api/demo/other");
    expect(await other.json()).toEqual({ other: true });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  test("처리가 4xx 로 끝나면 키를 풀어 고친 재시도를 막지 않는다", async () => {
    const failed = await send({ amount: -1 });
    expect(failed.status).toBe(409);
    expect(rpcCalls.at(-1)?.name).toBe("fn_idempotency_release");
    const retry = await send({ amount: 2 });
    expect(retry.status).toBe(201);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  test("본문 검증 실패(400)도 키를 푼다", async () => {
    const failed = await send({ amount: "x" });
    expect(failed.status).toBe(400);
    expect((await send({ amount: 2 })).status).toBe(201);
  });

  test("처리 중 예외(500)는 쓰기 뒤일 수 있어 끝난 결과로 저장하고, 같은 키는 저장한 500 problem 을 돌려주며 다시 처리하지 않는다", async () => {
    const failed = await send({ amount: 500 });
    expect(failed.status).toBe(500);
    const firstBody = await failed.json();
    expect(rpcCalls.at(-1)).toMatchObject({
      name: "fn_idempotency_complete",
      args: { p_status: 500, p_body: firstBody },
    });

    const again = await send({ amount: 500 });
    expect(again.status).toBe(500);
    expect(again.headers.get("content-type")).toBe("application/problem+json");
    expect(await again.json()).toEqual(firstBody);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  test("결과 저장이 한 번 실패하면 한 번 더 저장한다", async () => {
    completeFailures = 1;
    expect((await send({ amount: 3 })).status).toBe(201);
    expect(
      rpcCalls.filter((c) => c.name === "fn_idempotency_complete"),
    ).toHaveLength(2);
    expect((await send({ amount: 3 })).status).toBe(201);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  test("결과 저장이 두 번 실패해도 응답은 그대로 보내고 오류를 남긴다", async () => {
    completeFailures = 2;
    expect((await send({ amount: 3 })).status).toBe(201);
    expect(
      rpcCalls.filter((c) => c.name === "fn_idempotency_complete"),
    ).toHaveLength(2);
    expect(console.error).toHaveBeenCalled();
  });

  test("키를 잡는 DB 호출이 실패하면 500 이고 처리하지 않는다", async () => {
    rpcError = { message: "db down" };
    const response = await send({ amount: 3 });
    expect(response.status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  test("키를 잡을 때 임대 시간을 넘기지 않는다", async () => {
    await send({ amount: 3 });
    expect(rpcCalls[0]?.args).not.toHaveProperty("p_lease_seconds");
  });

  test("결과 저장이 두 번 실패하면 행은 처리 중으로 남고 같은 키는 409 로 막혀 다시 처리하지 않는다", async () => {
    completeFailures = 2;
    expect((await send({ amount: 3 })).status).toBe(201);
    const again = await send({ amount: 3 });
    expect(again.status).toBe(409);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  test("JSON 이 아닌 2xx 본문은 null 로 저장하고 던지지 않는다", async () => {
    const first = await send({}, undefined, "/api/demo/text");
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("ok");
    expect(rpcCalls.at(-1)).toMatchObject({
      name: "fn_idempotency_complete",
      args: { p_status: 200, p_body: null },
    });
    const again = await send({}, undefined, "/api/demo/text");
    expect(again.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
