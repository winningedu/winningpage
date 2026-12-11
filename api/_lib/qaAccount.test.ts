// QA 계정 보호: 관리자 판정 함수가 QA 관리자의 쓰기 요청만 막는지 본다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { resolveAdmin, resolveWinningAdmin } from "#api/_lib/adminAuth.js";
import { assertNotQaAccount, isQaAccount } from "#api/_lib/qaAccount.js";

interface World {
  qa: boolean;
  role: string;
}

/** 필요한 만큼만 흉내 낸 service_role 클라이언트. QA 판정 함수와 profiles 만 읽는다. */
function fakeAdmin(world: World): SupabaseClient {
  const rowsOf = (table: string) => {
    if (table === "profiles")
      return [{ id: "u1", email: "u1@t.local", role: world.role }];
    return [];
  };
  return {
    auth: {
      getUser: async () => ({
        data: { user: { id: "u1", email: "u1@t.local" } },
        error: null,
      }),
    },
    rpc: async (name: string) => ({
      data: name === "fn_is_qa_account" ? world.qa : null,
      error: null,
    }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.or = () => chain;
      chain.maybeSingle = async () => ({
        data: rowsOf(table)[0] ?? null,
        error: null,
      });
      // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더처럼 await 할 수 있어야 한다.
      chain.then = (resolve: (r: unknown) => unknown) =>
        resolve({ data: rowsOf(table), error: null });
      return chain;
    },
  } as unknown as SupabaseClient;
}

const req = (method: string) => ({
  method,
  headers: { authorization: "Bearer token" },
});

describe.each([
  ["resolveAdmin", resolveAdmin],
  ["resolveWinningAdmin", resolveWinningAdmin],
])("%s", (_name, resolve) => {
  test("QA 관리자의 쓰기 요청은 403 QA_ACCOUNT_READ_ONLY 로 막는다", async () => {
    const result = await resolve(
      fakeAdmin({ qa: true, role: "admin" }),
      req("POST"),
    );

    expect(result).toEqual({
      ok: false,
      status: 403,
      code: "QA_ACCOUNT_READ_ONLY",
      detail: "QA 계정이라 이 기능은 작동하지 않아요.",
    });
  });

  test("QA 관리자의 GET 은 통과한다", async () => {
    const result = await resolve(
      fakeAdmin({ qa: true, role: "admin" }),
      req("GET"),
    );

    expect(result).toEqual({ ok: true, userId: "u1", email: "u1@t.local" });
  });

  test("QA 가 아닌 관리자의 쓰기 요청은 그대로 통과한다", async () => {
    const result = await resolve(
      fakeAdmin({ qa: false, role: "admin" }),
      req("POST"),
    );

    expect(result).toEqual({ ok: true, userId: "u1", email: "u1@t.local" });
  });

  test("관리자가 아니면 QA 여부와 상관없이 기존처럼 403 관리자 권한 문구다", async () => {
    const result = await resolve(
      fakeAdmin({ qa: true, role: "user" }),
      req("POST"),
    );

    expect(result).toEqual({
      ok: false,
      status: 403,
      detail: "관리자 권한이 필요합니다.",
    });
  });
});

// 차단 스위치는 DB 하나다: fn_is_qa_account 가 app_settings.qa_account_guard_enabled 와 qa_accounts 를 함께 본다.
describe("isQaAccount 는 fn_is_qa_account 로 판정한다", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function rpcClient(answer: { data: unknown; error: unknown }) {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args });
        return answer;
      },
      from: () => {
        throw new Error("테이블을 직접 읽지 않는다");
      },
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  test.each([true, false])("함수가 %s 를 주면 그대로 쓴다", async (answer) => {
    const { client, calls } = rpcClient({ data: answer, error: null });

    await expect(isQaAccount(client, "u1")).resolves.toBe(answer);
    expect(calls).toEqual([
      { name: "fn_is_qa_account", args: { p_profile_id: "u1" } },
    ]);
  });

  test("함수 호출이 실패하면 QA 아님으로 보지 않고 던진다", async () => {
    const { client } = rpcClient({ data: null, error: { message: "db" } });

    await expect(isQaAccount(client, "u1")).rejects.toThrow();
  });

  test("환경 변수 QA_ACCOUNT_GUARD_ENABLED 는 보지 않는다", async () => {
    const { client } = rpcClient({ data: true, error: null });

    await expect(isQaAccount(client, "u1")).resolves.toBe(true);
    await expect(assertNotQaAccount(client, "u1")).rejects.toMatchObject({
      code: "QA_ACCOUNT_RESTRICTED",
    });
  });
});
