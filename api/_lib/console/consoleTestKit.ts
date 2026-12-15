// 콘솔 라우트 테스트용 가짜 service_role 클라이언트. 테스트 파일에서만 import 한다.
// 라우트가 부르는 rpc, 테이블 조회, 감사 로그 insert, Auth Admin 호출을 한 곳에서 흉내 내고
// 호출 순서(events)를 남겨 "DB 커밋 뒤에 Auth" 같은 순서 계약을 검증하게 한다.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { vi } from "vitest";

export interface KitState {
  /** auth.getUser(token) 를 부른 횟수. 이미 아는 사용자를 또 읽지 않는지 본다. */
  getUserCalls: number;
  user: { id: string; email: string } | null;
  actor: {
    kind: string;
    tenant_id: string | null;
    teacher_id: string | null;
    class_ids: string[];
    proxy_session_id: string | null;
    must_change_password: boolean | null;
  };
  rpc: Record<
    string,
    (args: Record<string, unknown>) => { data?: unknown; error?: unknown }
  >;
  /** 테이블별 읽기 에러. 있으면 그 테이블의 select 가 실패한다. */
  selectErrors: Record<string, unknown>;
  /** select().eq()/in()/maybeSingle() 가 돌려줄 값. 필터는 컬럼별 값(배열 가능). */
  rows: Record<string, (filters: Record<string, unknown>) => unknown>;
  inserts: { table: string; row: Record<string, unknown> }[];
  /** upsert() 로 쓴 행과 충돌 열. 에러는 insertErrors 를 따른다. */
  upserts: {
    ignoreDuplicates?: boolean | undefined;
    table: string;
    row: Record<string, unknown>;
    onConflict: string | undefined;
  }[];
  insertError: unknown;
  /** 테이블별 insert 에러. 있으면 insertError 보다 먼저 쓴다. */
  insertErrors: Record<string, unknown>;
  updates: {
    table: string;
    values: Record<string, unknown>;
    filters: Record<string, unknown>;
  }[];
  /** 테이블별 update 에러. 필터를 받아 에러를 돌려주면 그 update 가 실패한다. */
  updateErrors: Record<
    string,
    (filters: Record<string, unknown>) => unknown | undefined
  >;
  /** 테이블별 delete 에러. 있으면 그 테이블의 delete 가 실패한다. */
  deleteErrors: Record<string, unknown>;
  /** is(), not() 으로 건 조건. eq 와 달리 filters 에 섞지 않고 따로 쌓는다(기존 matchRows 가 모르는 키라서). */
  nullFilters: { table: string; method: "is" | "not"; args: unknown[] }[];
  /** delete() 를 건 테이블과 필터. */
  deletes: { table: string; filters: Record<string, unknown> }[];
  /** order() 로 정렬한 열. id 열이 없는 테이블을 id 로 정렬하는 실수를 테스트가 잡는 데 쓴다. */
  orders: { table: string; column: string }[];
  /** from() 마다 한 건. order(열, { ascending }) 와 limit(n) 을 건 경우 값이 채워진다. */
  reads: {
    table: string;
    orderBy?: { column: string; ascending: boolean };
    /** select(열 목록)에 준 문자열. */
    select?: string;
    /** select(열, 옵션)의 두 번째 인자. count, head 확인용. */
    selectOptions?: { count?: string; head?: boolean };
    limit?: number;
    /** range(from, to) 를 건 경우의 양 끝(포함). */
    range?: { from: number; to: number };
  }[];
  /** 호출 순서. "rpc:이름", "auth:동작", "insert:테이블". */
  events: string[];
  auth: {
    createUser: ReturnType<typeof vi.fn>;
    listUsers: ReturnType<typeof vi.fn>;
    getUserById: ReturnType<typeof vi.fn>;
    updateUserById: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
  };
}

export interface Captured {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * 읽기 라우트 테스트용. 라우트가 건 eq, in 필터를 메모리 행에 그대로 적용한다
 * (eq 는 문자열 비교, in 은 포함 여부). kit.rows.테이블 = (f) => matchRows(ROWS, f) 로 쓴다.
 */
export function matchRows<R extends Record<string, unknown>>(
  rows: R[],
  filters: Record<string, unknown>,
): R[] {
  return rows.filter((row) =>
    Object.entries(filters).every(([col, want]) => {
      // gte(col, v) 는 "col>=" 키로 담긴다. 날짜 문자열은 사전순 비교로 충분하다.
      if (col.endsWith(">="))
        return String(row[col.slice(0, -2)]) >= String(want);
      if (col.endsWith("<="))
        return String(row[col.slice(0, -2)]) <= String(want);
      if (col.endsWith("<"))
        return String(row[col.slice(0, -1)]) < String(want);
      return Array.isArray(want)
        ? want.includes(row[col])
        : String(row[col]) === String(want);
    }),
  );
}

export function schoolAdminActor(
  over: Partial<KitState["actor"]> = {},
): KitState["actor"] {
  return {
    kind: "school_admin",
    tenant_id: "tenant-1",
    teacher_id: "admin-teacher-1",
    class_ids: [],
    proxy_session_id: null,
    must_change_password: false,
    ...over,
  };
}

export function createKitState(): KitState {
  const events: string[] = [];
  const ok = (name: string) =>
    vi.fn(async () => {
      events.push(`auth:${name}`);
      return { data: { user: { id: "auth-user-1" } }, error: null };
    });
  return {
    getUserCalls: 0,
    user: { id: "profile-1", email: "admin@example.com" },
    actor: schoolAdminActor(),
    rpc: {},
    // 대행 행위자는 공통 처리부가 세션 사유를 읽는다. 기본은 쓰기가 되는 사유다.
    rows: { proxy_sessions: () => ({ reason: "roster_proxy" }) },
    selectErrors: {},
    inserts: [],
    upserts: [],
    insertError: null,
    insertErrors: {},
    updates: [],
    updateErrors: {},
    deleteErrors: {},
    nullFilters: [],
    deletes: [],
    orders: [],
    reads: [],
    events,
    auth: {
      createUser: ok("createUser"),
      listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })),
      getUserById: vi.fn(async () => ({ data: { user: null }, error: null })),
      updateUserById: ok("updateUserById"),
      deleteUser: ok("deleteUser"),
    },
  };
}

export function createFakeAdmin(state: KitState) {
  return {
    auth: {
      getUser: async () => {
        state.getUserCalls += 1;
        return {
          data: { user: state.user },
          error: state.user ? null : { message: "bad" },
        };
      },
      admin: state.auth,
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      state.events.push(`rpc:${name}`);
      if (name === "fn_console_actor") {
        return Promise.resolve({ data: [state.actor], error: null });
      }
      const handler = state.rpc[name];
      // QA 판정 함수는 따로 정하지 않으면 rows.qa_accounts 로 답한다(스위치는 켜진 것으로 본다).
      if (!handler && name === "fn_is_qa_account") {
        return Promise.resolve({
          data: Boolean(
            state.rows.qa_accounts?.({ profile_id: args.p_profile_id }),
          ),
          error: null,
        });
      }
      if (
        !handler &&
        (name === "fn_teacher_issue_claim" ||
          name === "fn_teacher_reissue_claim")
      ) {
        return Promise.resolve({ data: "claimed", error: null });
      }
      // 교사 로그인 아이디의 인증 이메일(attemptLogin 이 부른다).
      if (!handler && name === "fn_login_resolve_email") {
        return Promise.resolve({
          data: `${String(args.p_username).toLowerCase()}@teacher.schoolmentor.kr`,
          error: null,
        });
      }
      return Promise.resolve(
        handler ? handler(args) : { data: null, error: null },
      );
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {};
      let updating = false;
      let deleting = false;
      let upserting = false;
      let inserting = false;
      const read: KitState["reads"][number] = { table };
      state.reads.push(read);
      const result = () => {
        const updateError = updating
          ? state.updateErrors[table]?.(filters)
          : undefined;
        if (updateError) return { data: null, error: updateError };
        if ((upserting || inserting) && state.insertErrors[table]) {
          return { data: null, error: state.insertErrors[table] };
        }
        if (deleting && state.deleteErrors[table]) {
          return { data: null, error: state.deleteErrors[table] };
        }
        const writing = updating || deleting || upserting || inserting;
        if (!writing && state.selectErrors[table]) {
          return { data: null, error: state.selectErrors[table] };
        }
        let data = state.rows[table]?.(filters) ?? null;
        // select(열, { count }) 를 건 읽기는 범위를 자르기 전 행 수를 count 로 돌려준다.
        const count =
          read.selectOptions?.count && Array.isArray(data)
            ? data.length
            : undefined;
        if (read.selectOptions?.head) data = null;
        if (Array.isArray(data) && read.range) {
          data = data.slice(read.range.from, read.range.to + 1);
        }
        // limit 을 건 읽기만 정렬과 자르기를 흉내 낸다(그 밖의 읽기는 픽스처 순서 그대로).
        if (!Array.isArray(data) || read.limit === undefined) {
          return count === undefined
            ? { data, error: null }
            : { data, error: null, count };
        }
        const column = read.orderBy?.column;
        const sign = read.orderBy?.ascending === false ? -1 : 1;
        const sorted = column
          ? [...data].sort(
              (a, b) =>
                sign *
                String((a as Record<string, unknown>)[column]).localeCompare(
                  String((b as Record<string, unknown>)[column]),
                ),
            )
          : data;
        return { data: sorted.slice(0, read.limit), error: null };
      };
      chain.select = (
        columns?: string,
        options?: { count?: string; head?: boolean },
      ) => {
        if (typeof columns === "string") read.select = columns;
        if (options) read.selectOptions = options;
        return chain;
      };
      chain.eq = (col: string, value: unknown) => {
        filters[col] = value;
        return chain;
      };
      chain.in = (col: string, values: unknown[]) => {
        filters[col] = values;
        return chain;
      };
      chain.gte = (col: string, value: unknown) => {
        filters[`${col}>=`] = value;
        return chain;
      };
      chain.lte = (col: string, value: unknown) => {
        filters[`${col}<=`] = value;
        return chain;
      };
      chain.lt = (col: string, value: unknown) => {
        filters[`${col}<`] = value;
        return chain;
      };
      chain.range = (from: number, to: number) => {
        read.range = { from, to };
        return chain;
      };
      for (const m of ["like", "ilike"]) chain[m] = () => chain;
      for (const method of ["is", "not"] as const) {
        chain[method] = (...args: unknown[]) => {
          state.nullFilters.push({ table, method, args });
          return chain;
        };
      }
      chain.limit = (count: number) => {
        read.limit = count;
        return chain;
      };
      chain.order = (column: string, options?: { ascending?: boolean }) => {
        state.orders.push({ table, column });
        read.orderBy = { column, ascending: options?.ascending ?? true };
        return chain;
      };
      chain.maybeSingle = async () => result();
      chain.single = async () => result();
      // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
      chain.then = (resolve: (r: unknown) => unknown) => resolve(result());
      chain.update = (values: Record<string, unknown>) => {
        state.events.push(`update:${table}`);
        state.updates.push({ table, values, filters });
        updating = true;
        return chain;
      };
      chain.delete = () => {
        state.events.push(`delete:${table}`);
        state.deletes.push({ table, filters });
        deleting = true;
        return chain;
      };
      chain.upsert = (
        row: Record<string, unknown>,
        options?: { onConflict?: string; ignoreDuplicates?: boolean },
      ) => {
        state.events.push(`upsert:${table}`);
        state.upserts.push({
          table,
          row,
          onConflict: options?.onConflict,
          ignoreDuplicates: options?.ignoreDuplicates,
        });
        // upsert(...).select().single() 로 저장된 행을 읽는 호출부도 흉내 낸다.
        return Object.assign(
          Promise.resolve({ error: state.insertErrors[table] ?? null }),
          {
            select: () => {
              upserting = true;
              return chain;
            },
          },
        );
      };
      chain.insert = (row: Record<string, unknown>) => {
        state.events.push(`insert:${table}`);
        state.inserts.push({ table, row });
        // insert(...).select().single() 로 만든 행을 읽는 호출부도 흉내 낸다.
        return Object.assign(
          Promise.resolve({
            error: state.insertErrors[table] ?? state.insertError,
          }),
          {
            select: () => {
              inserting = true;
              return chain;
            },
          },
        );
      };
      return chain;
    },
  };
}

/** 라우트 핸들러를 Bearer 토큰 요청으로 한 번 부르고 응답을 모은다. */
export async function callHandler(
  handler: (req: VercelRequest, res: VercelResponse) => Promise<void>,
  body: unknown,
  method = "POST",
  query: Record<string, string> = {},
): Promise<Captured> {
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
    // problem 응답과 204 는 res.end 로 나간다.
    end(payload?: string) {
      if (payload) captured.body = JSON.parse(payload);
      return res;
    },
  } as unknown as VercelResponse;
  await handler(
    {
      method,
      headers: { authorization: "Bearer token" },
      query,
      body,
    } as unknown as VercelRequest,
    res,
  );
  return captured;
}
