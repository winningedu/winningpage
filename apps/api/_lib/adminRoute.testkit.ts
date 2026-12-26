// 어드민 라우트 테스트용 가짜. consoleTestKit 은 필터를 한 키에 한 값만 담고 count, insert().select().single(), or 를 모르고,
// fakeSupabase.testkit 은 행 기반이라 range, 정렬 인자 단언이 어렵다. 여기는 호출한 메서드와 인자를 그대로 기록하고
// 테이블별 응답 함수가 그 기록을 보고 결과를 정한다(인자 단언용). 필요한 만큼만 둔다.

import type { VercelRequest, VercelResponse } from "@vercel/node";

export type Result = { data?: unknown; error?: unknown; count?: number | null };
export type Call = { method: string; args: unknown[] };
export type Query = { table: string; calls: Call[] };
export type Respond = (query: Query) => Result;

const EMPTY: Result = { data: null, error: null };

/** 쿼리에 건 같은 이름의 호출 전부. */
export function callsOf(query: Query, method: string): Call[] {
  return query.calls.filter((call) => call.method === method);
}

/** 쿼리에 건 첫 호출의 인자. 없으면 undefined. */
export function argsOf(query: Query, method: string): unknown[] | undefined {
  return callsOf(query, method)[0]?.args;
}

export function createRecorder(
  tables: Record<string, Respond> = {},
  rpcs: Record<string, (args: Record<string, unknown>) => Result> = {},
) {
  const queries: Query[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];

  function from(table: string) {
    const query: Query = { table, calls: [] };
    queries.push(query);
    const result = () => tables[table]?.(query) ?? EMPTY;
    const chain: unknown = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            return (resolve: (value: Result) => unknown) => resolve(result());
          }
          return (...args: unknown[]) => {
            query.calls.push({ method: String(prop), args });
            // single, maybeSingle 은 끝에서 한 행으로 받는다.
            if (prop === "single" || prop === "maybeSingle") {
              return Promise.resolve(result());
            }
            return chain;
          };
        },
      },
    );
    return chain;
  }

  function rpc(name: string, args: Record<string, unknown>) {
    rpcCalls.push({ name, args });
    const handler = rpcs[name];
    // QA 판정 함수(fn_is_qa_account)는 따로 정하지 않으면 qa_accounts 응답으로 답한다(스위치는 켜진 것으로 본다).
    if (!handler && name === "fn_is_qa_account") {
      const qa = tables.qa_accounts?.({
        table: "qa_accounts",
        calls: [{ method: "eq", args: ["profile_id", args.p_profile_id] }],
      });
      return Promise.resolve({
        data: Boolean(qa?.data),
        error: qa?.error ?? null,
      });
    }
    // 목록을 돌려주는 rpc 는 order, range 를 이어 걸고 끝에서 await 한다.
    const chain: object = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            return (resolve: (value: Result) => unknown) =>
              resolve(handler?.(args) ?? EMPTY);
          }
          return () => chain;
        },
      },
    );
    return chain;
  }

  return { from, rpc, queries, rpcCalls };
}

/** 테이블의 첫 쿼리. 없으면 테스트가 잘못된 것이라 던진다. */
export function firstQuery(
  recorder: { queries: Query[] },
  table: string,
): Query {
  const query = recorder.queries.find((item) => item.table === table);
  if (!query) throw new Error(`${table} 쿼리가 없습니다.`);
  return query;
}

/** 같은 테이블을 여러 번 읽는 쿼리를 모은다. */
export function queriesOn(
  recorder: { queries: Query[] },
  table: string,
): Query[] {
  return recorder.queries.filter((query) => query.table === table);
}

export interface AdminFakeOptions {
  /** fn_admin_effective_permissions 가 돌려줄 행. */
  permissions: { resource_key: string; level: string }[];
  tables?: Record<string, Respond>;
  rpcs?: Record<string, (args: Record<string, unknown>) => Result>;
}

/** Hono admin() 을 통과하는 service_role 가짜. 관리자 판정과 권한 rpc 는 여기서 처리한다. */
export function createAdminFake(options: AdminFakeOptions) {
  // 관리자 판정(select("role"))만 가로채고 나머지 profiles 읽기는 테스트가 정한 응답으로 보낸다.
  const profiles: Respond = (query) =>
    argsOf(query, "select")?.[0] === "role"
      ? { data: { role: "admin" }, error: null }
      : (options.tables?.profiles?.(query) ?? EMPTY);
  const recorder = createRecorder(
    { ...options.tables, profiles },
    options.rpcs,
  );
  return {
    auth: {
      getUser: async () => ({
        data: { user: { id: "admin-1" } },
        error: null,
      }),
    },
    from: recorder.from,
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "fn_admin_effective_permissions") {
        return Promise.resolve({ data: options.permissions, error: null });
      }
      // 멱등 키 함수는 따로 정하지 않으면 처음 요청으로 보고 rpcCalls 에 남기지 않는다(apps/api/_lib/hono/idempotency.test.ts 가 본다).
      if (name.startsWith("fn_idempotency_") && !options.rpcs?.[name]) {
        return Promise.resolve(
          name === "fn_idempotency_claim"
            ? { data: { state: "claimed" }, error: null }
            : EMPTY,
        );
      }
      // 콘솔 대행 판정은 따로 정하지 않으면 대행이 아니고 rpcCalls 에 남기지 않는다.
      if (name === "fn_console_actor" && !options.rpcs?.[name]) {
        return Promise.resolve({ data: [{ kind: "none" }], error: null });
      }
      // QA 판정도 관리자 판정의 일부라 rpcCalls 에 남기지 않는다. 답은 qa_accounts 응답에서 낸다.
      if (name === "fn_is_qa_account" && !options.rpcs?.[name]) {
        const qa = options.tables?.qa_accounts?.({
          table: "qa_accounts",
          calls: [{ method: "eq", args: ["profile_id", args.p_profile_id] }],
        });
        return Promise.resolve({
          data: Boolean(qa?.data),
          error: qa?.error ?? null,
        });
      }
      return recorder.rpc(name, args);
    },
    queries: recorder.queries,
    rpcCalls: recorder.rpcCalls,
  };
}

export interface Captured {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

/** Hono 라우트. app 은 루트 앱(apps/api/_routes/app.ts), path 는 라우트 경로 패턴(예: /api/admin/coupons/:id). */
export interface HonoRoute {
  app: {
    request: (
      input: string,
      init?: RequestInit,
    ) => Response | Promise<Response>;
  };
  path: string;
}

// 경로의 :이름 은 같은 이름의 query 값으로 채우고(없으면 빈 구간이라 404), 나머지 query 는 쿼리스트링으로 보낸다.
async function callHonoRoute(
  route: HonoRoute,
  request: {
    method?: string;
    query?: Record<string, string>;
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<Captured> {
  const search = new URLSearchParams();
  const used = new Set<string>();
  const path = route.path.replace(/:([A-Za-z]+)/g, (_match, name: string) => {
    used.add(name);
    return encodeURIComponent(request.query?.[name] ?? "");
  });
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (!used.has(key)) search.set(key, value);
  }
  const query = search.toString();
  const response = await route.app.request(query ? `${path}?${query}` : path, {
    method: request.method ?? "GET",
    headers: {
      authorization: "Bearer admin-token",
      ...(request.body === undefined
        ? {}
        : { "content-type": "application/json" }),
      // 돈, 이용횟수, 쿠폰 POST 는 Idempotency-Key 를 요구한다. 다른 라우트는 이 헤더를 읽지 않는다.
      ...(request.method === "POST"
        ? { "idempotency-key": "test-idempotency-key" }
        : {}),
      ...request.headers,
    },
    ...(request.body === undefined
      ? {}
      : { body: JSON.stringify(request.body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === "" ? undefined : JSON.parse(text),
    headers: Object.fromEntries(response.headers.entries()),
  };
}

/**
 * 라우트를 Bearer 토큰 요청으로 한 번 부른다. 가짜 req, res 를 받는 핸들러는 그대로, Hono 라우트는 app.request() 로 부른다.
 * problem 바디와 json 바디를 모두 받는다. Hono 쪽 headers 의 키는 소문자다.
 */
export async function callRoute(
  handler:
    | ((req: VercelRequest, res: VercelResponse) => Promise<void>)
    | HonoRoute,
  request: {
    method?: string;
    query?: Record<string, string>;
    body?: unknown;
    /** 요청 헤더를 더한다(예: X-Time-Zone). Authorization 은 기본으로 들어간다. */
    headers?: Record<string, string>;
  } = {},
): Promise<Captured> {
  if (typeof handler !== "function") return callHonoRoute(handler, request);
  const captured: Captured = { status: 0, body: undefined, headers: {} };
  const res = {
    setHeader: (key: string, value: string) => {
      captured.headers[key] = value;
    },
    status(code: number) {
      captured.status = code;
      return res;
    },
    json(payload: unknown) {
      captured.body = payload;
      return res;
    },
    end(payload?: string) {
      // 204 는 본문 없이 끝난다.
      captured.body = payload === undefined ? undefined : JSON.parse(payload);
      return res;
    },
  } as unknown as VercelResponse;
  await handler(
    {
      method: request.method ?? "GET",
      headers: { authorization: "Bearer admin-token", ...request.headers },
      query: request.query ?? {},
      body: request.body,
    } as unknown as VercelRequest,
    res,
  );
  return captured;
}

export function problemCode(body: unknown): string | undefined {
  return (body as { code?: string }).code;
}
