// 왜 apps/api/_lib/console/consoleTestKit.ts 와 별개로 있나: consoleTestKit 은 호출한 필터를 기록하고
// 테이블별 행을 미리 정해 두는 방식(필터 단언)이라, 필터를 실제로 적용한 결과 행을 봐야 하는
// 동작(번호 중복 범위, 인증 선점 등)을 검증하기 어렵다. 이 파일은 그 용도의 행 기반 가짜다.
// 더 키우지 않는다: 필요한 쿼리 메서드가 더 늘면 이 가짜를 넓히지 말고 consoleTestKit 쪽을 쓴다.
// 핸들러 테스트용 메모리 Supabase 가짜. 실제 쿼리 빌더처럼 필터를 적용해서,
// 테스트가 "어떤 필터를 걸었는지"가 아니라 "그 결과 어떤 행이 보이는지"로
// 동작을 검증하게 한다. 필요한 만큼만 지원한다(select, eq, is, not, or, order,
// limit, maybeSingle, update, rpc, delete, auth.admin.updateUserById, tenants!profiles_tenant_id_fkey(name), issued_accounts(profile_id) 임베드).

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export type FakeDb = {
  tables: Record<string, Row[]>;
  rpcs: Record<string, (args: Record<string, unknown>) => unknown>;
  rpcCalls: { name: string; args: Record<string, unknown> }[];
  passwordUpdates: { id: string; password: string }[];
};

export function createFakeDb(init: Partial<FakeDb> = {}): FakeDb {
  return {
    tables: init.tables ?? {},
    rpcs: init.rpcs ?? {},
    rpcCalls: [],
    passwordUpdates: [],
  };
}

function matchOr(expr: string): Filter {
  const conds = expr.split(",").map((part) => {
    const [col, op, ...rest] = part.split(".");
    return { col: col!, op, value: rest.join(".") };
  });
  return (row) =>
    conds.some((c) => c.op === "eq" && String(row[c.col] ?? "") === c.value);
}

class Query {
  private filters: Filter[] = [];
  private orderBy: { col: string; asc: boolean } | null = null;
  private max: number | null = null;
  private offset = 0;
  private single = false;
  private patch: Row | null = null;
  private embedTenant = false;
  private embedIssued = false;
  private ambiguousEmbed = false;
  private returnUpdated = false;
  private deleting = false;
  private db: FakeDb;
  private table: string;

  constructor(db: FakeDb, table: string) {
    this.db = db;
    this.table = table;
  }

  select(cols = "*") {
    // update(...).select() 는 갱신된 행을 돌려준다(조건부 선점 확인용).
    if (this.patch) this.returnUpdated = true;
    // profiles 와 tenants 는 FK 가 둘이라 힌트 없는 임베드는 PostgREST 가 PGRST201 로 거부한다.
    this.ambiguousEmbed = /tenants\(/.test(cols);
    this.embedTenant = /tenants!profiles_tenant_id_fkey\(/.test(cols);
    this.embedIssued = /issued_accounts\(/.test(cols);
    return this;
  }
  update(patch: Row) {
    this.patch = patch;
    return this;
  }
  delete() {
    this.deleting = true;
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value);
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[col]));
    return this;
  }
  is(col: string, value: unknown) {
    this.filters.push((r) => (r[col] ?? null) === value);
    return this;
  }
  not(col: string, op: string, value: unknown) {
    if (op === "is")
      this.filters.push((r) => (r[col] ?? null) !== (value ?? null));
    return this;
  }
  or(expr: string) {
    this.filters.push(matchOr(expr));
    return this;
  }
  order(col: string, opts?: { ascending: boolean }) {
    // supabase-js 처럼 방향을 안 주면 오름차순이다.
    this.orderBy = { col, asc: opts?.ascending ?? true };
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  range(from: number, to: number) {
    this.offset = from;
    this.max = to - from + 1;
    return this;
  }
  returns() {
    return this;
  }
  maybeSingle() {
    this.single = true;
    return this;
  }

  private run() {
    if (this.ambiguousEmbed)
      return {
        data: null,
        error: { code: "PGRST201", message: "tenants 임베드 관계가 모호함" },
      };
    const all = this.db.tables[this.table] ?? [];
    let rows = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.deleting) {
      this.db.tables[this.table] = all.filter((r) => !rows.includes(r));
      return { data: null, error: null };
    }
    if (this.patch) {
      for (const r of rows) Object.assign(r, this.patch);
      return {
        data: this.returnUpdated ? rows.map((r) => ({ ...r })) : null,
        error: null,
      };
    }
    if (this.orderBy) {
      const { col, asc } = this.orderBy;
      rows = [...rows].sort((a, b) =>
        String(a[col]) < String(b[col]) ? (asc ? -1 : 1) : asc ? 1 : -1,
      );
    }
    if (this.max !== null)
      rows = rows.slice(this.offset, this.offset + this.max);
    if (this.embedTenant) {
      const tenants = this.db.tables.tenants ?? [];
      rows = rows.map((r) => ({
        ...r,
        tenants: tenants.find((t) => t.id === r.tenant_id) ?? null,
      }));
    }
    // issued_accounts 는 profile_id 가 PK 라 PostgREST 가 객체 하나 또는 null 로 준다.
    if (this.embedIssued) {
      const issued = this.db.tables.issued_accounts ?? [];
      rows = rows.map((r) => ({
        ...r,
        issued_accounts: issued.find((i) => i.profile_id === r.id) ?? null,
      }));
    }
    return { data: this.single ? (rows[0] ?? null) : rows, error: null };
  }

  // await 로 결과를 받는 supabase-js 빌더 흉내(thenable).
  // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
  then<R1 = { data: unknown; error: unknown }, R2 = never>(
    onfulfilled?:
      | ((v: { data: unknown; error: unknown }) => R1 | PromiseLike<R1>)
      | null,
    onrejected?: ((e: unknown) => R2 | PromiseLike<R2>) | null,
  ) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
}

export function createFakeSupabase(db: FakeDb) {
  return {
    from: (table: string) => new Query(db, table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      // 멱등 키 함수는 따로 정하지 않으면 처음 요청으로 보고 rpcCalls 에 남기지 않는다(apps/api/_lib/hono/idempotency.test.ts 가 본다).
      if (!db.rpcs[name] && name.startsWith("fn_idempotency_")) {
        return {
          data: name === "fn_idempotency_claim" ? { state: "claimed" } : null,
          error: null,
        };
      }
      // 프리미엄 기간 판정도 따로 정하지 않으면 기간 밖으로 보고 rpcCalls 에 남기지 않는다.
      if (!db.rpcs[name] && name === "fn_premium_in_period") {
        return { data: false, error: null };
      }
      db.rpcCalls.push({ name, args });
      // QA 판정 함수는 따로 정하지 않으면 qa_accounts 행으로 답한다(스위치는 켜진 것으로 본다).
      if (!db.rpcs[name] && name === "fn_is_qa_account") {
        const qa = db.tables.qa_accounts ?? [];
        return {
          data: qa.some((row) => row.profile_id === args.p_profile_id),
          error: null,
        };
      }
      try {
        return { data: db.rpcs[name]?.(args) ?? null, error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
    auth: {
      admin: {
        updateUserById: async (id: string, attrs: { password: string }) => {
          db.passwordUpdates.push({ id, password: attrs.password });
          return { error: null };
        },
        signOut: async () => ({ error: null }),
      },
    },
  };
}

type Rpc = (name: string, args?: unknown) => unknown;

/**
 * 센 기록이 없고 프리미엄 기간 밖인 위닝 회원의 가짜. rpc 만 갖던 테스트에 넘기며,
 * 기간 판정은 넘겨받은 rpc 의 호출 기록에 남기지 않는다.
 */
export function nonPremiumDb(
  rpc: Rpc = async () => ({ data: null, error: null }),
) {
  return {
    from: createFakeSupabase(createFakeDb()).from,
    rpc: (name: string, args?: unknown) =>
      name === "fn_premium_in_period"
        ? Promise.resolve({ data: false, error: null })
        : rpc(name, args),
  };
}

/** 차감 기준 판정이 읽는 표와 함수만 가진 가짜. */
export function usageDb({
  inPeriod = false,
  tables = {},
}: {
  inPeriod?: boolean | undefined;
  tables?: FakeDb["tables"];
} = {}) {
  return createFakeSupabase(
    createFakeDb({
      tables: {
        growth_reports: [],
        selfeval_sessions: [],
        tenant_usage_events: [],
        performance_credit_ledger: [],
        ...tables,
      },
      rpcs: { fn_premium_in_period: () => inPeriod },
    }),
  );
}

export type FakeResponse = {
  status: number;
  body: unknown;
  headers: Record<string, string>;
};

/** 라우트 핸들러를 가짜 req/res 로 호출하고 응답을 돌려준다. */
export async function callHandler(
  handler: (req: never, res: never) => unknown,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<FakeResponse> {
  const captured: FakeResponse = { status: 0, body: undefined, headers: {} };
  const res = {
    setHeader: (k: string, v: string) => {
      captured.headers[k] = v;
    },
    status(code: number) {
      captured.status = code;
      return res;
    },
    json(payload: unknown) {
      captured.body = payload;
      return res;
    },
  };
  const req = { method: "POST", body, headers, socket: {} };
  await handler(req as never, res as never);
  return captured;
}
