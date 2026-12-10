// 결제 화면 라우트 테스트 공용 가짜. 호출자 토큰의 클라이언트(createSupabaseUserClient)가 받은 호출을 모으고 미리 정한 결과를 돌려준다.
// 관리자 클라이언트는 토큰 "good-token" 만 사용자 "me" 로 받아 주고, Idempotency-Key 저장 RPC 의 호출도 모은다.

export const GOOD_TOKEN = "good-token";
export const ME = "me";

export interface UserCall {
  token: string;
  kind: "rpc" | "from";
  name: string;
  args?: unknown;
  chain: [method: string, args: unknown[]][];
}

interface Result {
  data: unknown;
  /** supabase-js 의 PostgrestError 는 Error 를 잇고 code 를 가진다. */
  error: (Error & { code?: string }) | null;
}

export const kit = {
  calls: [] as UserCall[],
  rpc: {} as Record<string, Result>,
  rows: {} as Record<string, Result>,
  adminCalls: [] as { name: string; args: unknown }[],
  claim: { state: "claimed" } as Record<string, unknown>,
  reset() {
    kit.calls = [];
    kit.rpc = {};
    kit.rows = {};
    kit.adminCalls = [];
    kit.claim = { state: "claimed" };
  },
};

const OK: Result = { data: null, error: null };

export function pgError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}

export function createUserClient(token: string) {
  return {
    rpc: async (name: string, args?: unknown) => {
      kit.calls.push({ token, kind: "rpc", name, args, chain: [] });
      return kit.rpc[name] ?? OK;
    },
    from: (table: string) => {
      const call: UserCall = { token, kind: "from", name: table, chain: [] };
      kit.calls.push(call);
      const result = () => kit.rows[table] ?? OK;
      const builder = {
        select: (...args: unknown[]) => {
          call.chain.push(["select", args]);
          return builder;
        },
        eq: (...args: unknown[]) => {
          call.chain.push(["eq", args]);
          return builder;
        },
        is: (...args: unknown[]) => {
          call.chain.push(["is", args]);
          return builder;
        },
        in: (...args: unknown[]) => {
          call.chain.push(["in", args]);
          return builder;
        },
        maybeSingle: async () => {
          call.chain.push(["maybeSingle", []]);
          return result();
        },
        // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
        then: (
          resolve: (value: Result) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(result()).then(resolve, reject),
      };
      return builder;
    },
  };
}

export function createAuthAdmin() {
  return {
    auth: {
      getUser: async (token: string) =>
        token === GOOD_TOKEN
          ? { data: { user: { id: ME } }, error: null }
          : { data: { user: null }, error: { message: "bad" } },
    },
    rpc: async (name: string, args: unknown) => {
      kit.adminCalls.push({ name, args });
      return {
        data: name === "fn_idempotency_claim" ? kit.claim : null,
        error: null,
      };
    },
  };
}
