// 마이페이지 라우트 테스트 공용 가짜. 호출자 토큰의 클라이언트(createSupabaseUserClient)가 받은 호출을 모으고, 미리 정한 결과를 돌려준다.
// 인증용 관리자 클라이언트(auth.getUser)는 토큰 "good-token" 만 사용자 "me" 로 받아 준다.

export const GOOD_TOKEN = "good-token";
export const ME = "me";
/** 서비스 롤 클라이언트(createSupabaseAdmin)가 부른 RPC 를 kit.calls 에 남길 때의 token 칸 값. */
export const SERVICE_ROLE = "service-role";

export interface UserCall {
  token: string;
  kind: "rpc" | "from";
  name: string;
  args?: unknown;
  chain: [method: string, args: unknown[]][];
}

interface Result {
  data: unknown;
  /** head 개수 조회(select 의 count 옵션)의 개수. */
  count?: number | null;
  /** supabase-js 의 PostgrestError 는 Error 를 잇고 code 를 가진다. */
  error: (Error & { code?: string }) | null;
}

export const kit = {
  calls: [] as UserCall[],
  rpc: {} as Record<string, Result>,
  /** 서비스 롤 클라이언트의 rpc 결과. */
  adminRpc: {} as Record<string, Result | ((args: unknown) => Result)>,
  rows: {} as Record<string, Result>,
  writes: {} as Record<string, Result>,
  reset() {
    kit.calls = [];
    kit.rpc = {};
    kit.adminRpc = {};
    kit.rows = {};
    kit.writes = {};
  },
};

const OK: Result = { data: null, error: null };

export function createUserClient(token: string) {
  return {
    rpc: async (name: string, args?: unknown) => {
      kit.calls.push({ token, kind: "rpc", name, args, chain: [] });
      return kit.rpc[name] ?? OK;
    },
    from: (table: string) => {
      const call: UserCall = { token, kind: "from", name: table, chain: [] };
      kit.calls.push(call);
      const builder = {
        select: (...args: unknown[]) => {
          call.chain.push(["select", args]);
          return builder;
        },
        eq: (...args: unknown[]) => {
          call.chain.push(["eq", args]);
          return builder;
        },
        in: (...args: unknown[]) => {
          call.chain.push(["in", args]);
          return builder;
        },
        or: (...args: unknown[]) => {
          call.chain.push(["or", args]);
          return builder;
        },
        order: (...args: unknown[]) => {
          call.chain.push(["order", args]);
          return builder;
        },
        overrideTypes: () => builder,
        is: (...args: unknown[]) => {
          call.chain.push(["is", args]);
          return builder;
        },
        // 끝 메서드 없이 await 하는 목록 조회.
        // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
        then: (
          resolve: (value: Result) => unknown,
          reject?: (reason: unknown) => unknown,
        ) => Promise.resolve(kit.rows[table] ?? OK).then(resolve, reject),
        maybeSingle: async () => {
          call.chain.push(["maybeSingle", []]);
          return kit.rows[table] ?? OK;
        },
        upsert: async (...args: unknown[]) => {
          call.chain.push(["upsert", args]);
          return kit.writes[table] ?? OK;
        },
        // update(...).eq(...).select(...) 를 await 한다. 정하지 않으면 한 행을 고친 것으로 돌려준다.
        update: (...args: unknown[]) => {
          call.chain.push(["update", args]);
          const write = {
            eq: (...eqArgs: unknown[]) => {
              call.chain.push(["eq", eqArgs]);
              return write;
            },
            select: (...selectArgs: unknown[]) => {
              call.chain.push(["select", selectArgs]);
              return write;
            },
            // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
            then: (
              resolve: (value: Result) => unknown,
              reject?: (reason: unknown) => unknown,
            ) =>
              Promise.resolve(
                kit.writes[table] ?? { data: [{ id: ME }], error: null },
              ).then(resolve, reject),
          };
          return write;
        },
      };
      return builder;
    },
  };
}

export function createAuthAdmin() {
  return {
    rpc: async (name: string, args?: unknown) => {
      kit.calls.push({
        token: SERVICE_ROLE,
        kind: "rpc",
        name,
        args,
        chain: [],
      });
      const result = kit.adminRpc[name] ?? OK;
      return typeof result === "function" ? result(args) : result;
    },
    auth: {
      getUser: async (token: string) =>
        token === GOOD_TOKEN
          ? { data: { user: { id: ME } }, error: null }
          : { data: { user: null }, error: { message: "bad" } },
    },
  };
}
