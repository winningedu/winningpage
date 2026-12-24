// 섹션 라우트 테스트용 메모리 DB. 테스트 파일에서만 import 한다.
// consoleTestKit 의 가짜는 or, neq, insert().select().single() 을 모르고 필터를 기록만 해서,
// 인증과 권한(rpc)은 그 가짜를 쓰고 섹션 테이블만 여기서 실제 행에 필터를 적용해 흉내 낸다.
// 호출 기록(calls)으로 "어떤 쿼리를 걸었는지"도 단언할 수 있다.

import {
  createFakeAdmin,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";

type Row = Record<string, unknown>;
type Op = "select" | "insert" | "update" | "delete";
type Filter = [
  column: string,
  kind: "eq" | "neq" | "in" | "gte" | "like" | "notNull",
  value: unknown,
];

export interface SectionCall {
  table: string;
  op: Op;
  filters: Filter[];
  or?: string;
  /** or 를 여러 번 걸면 모두 만족해야 한다(PostgREST). */
  ors?: string[];
  orders: [column: string, ascending: boolean][];
  range?: [from: number, to: number];
  limit?: number;
  count: boolean;
  values?: Row;
  /** select(열 목록)에 준 문자열. 행은 거르지 않고 기록만 한다. */
  columns?: string;
}

export interface SectionDb {
  tables: Record<string, Row[]>;
  calls: SectionCall[];
  /** 테이블과 동작이 맞으면 그 쿼리가 이 에러로 실패한다(계속 유지). */
  errors: { table: string; op: Op; error: unknown }[];
}

export function createSectionDb(tables: Record<string, Row[]>): SectionDb {
  return { tables, calls: [], errors: [] };
}

const compare = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b));

const CONDITION = /(\w+)\.(is|lt|eq|imatch|match)\.("(?:\\.|[^"\\])*"|[^,]*)/g;

/** or 문자열의 조건 중 하나라도 맞으면 true. 쓰는 연산자만 흉내 낸다. */
function matchesOr(row: Row, group: string) {
  return [...group.matchAll(CONDITION)].some(([, column, op, raw]) => {
    const value = raw?.startsWith('"')
      ? raw.slice(1, -1).replace(/\\(.)/g, "$1")
      : String(raw);
    const cell = row[column as string];
    if (op === "is") return cell == null;
    if (cell == null) return false;
    if (op === "lt") return compare(cell, value) < 0;
    if (op === "eq") return String(cell) === value;
    return new RegExp(value, op === "imatch" ? "i" : "").test(String(cell));
  });
}

/** like 의 % 와 _ 만 와일드카드다. */
function likes(cell: string, pattern: unknown) {
  const source = String(pattern)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replaceAll("%", ".*")
    .replaceAll("_", ".");
  return new RegExp(`^${source}$`).test(cell);
}

class Builder {
  private call: SectionCall;
  private returning = false;
  private mode: "many" | "single" | "maybeSingle" = "many";
  private db: SectionDb;
  private table: string;

  constructor(db: SectionDb, table: string, op: Op, values?: Row) {
    this.db = db;
    this.table = table;
    this.call = {
      table,
      op,
      filters: [],
      orders: [],
      count: false,
      ...(values ? { values } : {}),
    };
    db.calls.push(this.call);
  }

  select(columns?: string, options?: { count?: string }) {
    if (columns !== undefined) this.call.columns = columns;
    if (this.call.op === "select") this.call.count = options?.count === "exact";
    else this.returning = true;
    return this;
  }
  eq(column: string, value: unknown) {
    this.call.filters.push([column, "eq", value]);
    return this;
  }
  neq(column: string, value: unknown) {
    this.call.filters.push([column, "neq", value]);
    return this;
  }
  in(column: string, value: unknown[]) {
    this.call.filters.push([column, "in", value]);
    return this;
  }
  gte(column: string, value: unknown) {
    this.call.filters.push([column, "gte", value]);
    return this;
  }
  like(column: string, pattern: string) {
    this.call.filters.push([column, "like", pattern]);
    return this;
  }
  /** 쓰는 형태인 not(열, "is", null) 만 흉내 낸다. */
  not(column: string, _operator: "is", _value: null) {
    this.call.filters.push([column, "notNull", null]);
    return this;
  }
  or(expression: string) {
    this.call.or = expression;
    this.call.ors = [...(this.call.ors ?? []), expression];
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.call.orders.push([column, options?.ascending ?? true]);
    return this;
  }
  range(from: number, to: number) {
    this.call.range = [from, to];
    return this;
  }
  limit(count: number) {
    this.call.limit = count;
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybeSingle";
    return this;
  }

  private matches(row: Row) {
    if (!(this.call.ors ?? []).every((group) => matchesOr(row, group))) {
      return false;
    }
    return this.call.filters.every(([column, kind, value]) => {
      const cell = row[column];
      if (kind === "in") return (value as unknown[]).includes(cell);
      if (kind === "notNull") return cell != null;
      if (kind === "gte") return compare(cell, value) >= 0;
      if (kind === "like") return cell != null && likes(String(cell), value);
      return kind === "eq"
        ? String(cell) === String(value)
        : String(cell) !== String(value);
    });
  }

  private run(): { data: unknown; error: unknown; count?: number | null } {
    const { op } = this.call;
    const failure = this.db.errors.find(
      (entry) => entry.table === this.table && entry.op === op,
    );
    if (failure) return { data: null, error: failure.error };
    const rows = this.db.tables[this.table] ?? [];
    let affected: Row[] = [];
    if (op === "insert") {
      const row = { id: `new-${rows.length + 1}`, ...this.call.values };
      rows.push(row);
      affected = [row];
    } else if (op === "update") {
      affected = rows.filter((row) => this.matches(row));
      for (const row of affected) Object.assign(row, this.call.values);
    } else if (op === "delete") {
      affected = rows.filter((row) => this.matches(row));
      this.db.tables[this.table] = rows.filter(
        (row) => !affected.includes(row),
      );
    } else {
      affected = rows.filter((row) => this.matches(row));
    }
    const total = affected.length;
    if (op === "select") {
      const { orders, range } = this.call;
      if (orders.length > 0) {
        affected = [...affected].sort((a, b) => {
          for (const [column, ascending] of orders) {
            const diff = compare(a[column], b[column]);
            if (diff !== 0) return ascending ? diff : -diff;
          }
          return 0;
        });
      }
      // PostgREST 는 count 와 함께 요청한 범위가 끝을 넘으면 416 을 준다.
      if (this.call.count && range && range[0] > 0 && range[0] >= total) {
        return {
          data: null,
          error: { code: "PGRST103", message: "range not satisfiable" },
          count: null,
        };
      }
      if (range) affected = affected.slice(range[0], range[1] + 1);
      if (this.call.limit !== undefined) {
        affected = affected.slice(0, this.call.limit);
      }
      // PostgREST 는 한 응답에 1000행까지만 준다.
      affected = affected.slice(0, SUPABASE_PAGE_ROWS);
    }
    const count = this.call.count ? total : null;
    if (op !== "select" && !this.returning) {
      return { data: null, error: null, count };
    }
    if (this.mode === "many") return { data: affected, error: null, count };
    if (affected[0]) return { data: affected[0], error: null, count };
    return this.mode === "single"
      ? { data: null, error: { code: "PGRST116", message: "no rows" }, count }
      : { data: null, error: null, count };
  }

  // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
  then(resolve: (value: unknown) => unknown) {
    return resolve(this.run());
  }
}

/** 관리자 로그인 + 그 메뉴 키 권한 등급을 심는다(none 이면 권한 행이 없다). */
export function seedAdmin(
  state: KitState,
  level: "view" | "download" | "edit" | "none",
  menuKey: string,
) {
  state.user = { id: "admin-1", email: "admin@example.com" };
  state.rows.profiles = () => ({ role: "admin" });
  state.rpc.fn_admin_effective_permissions = () => ({
    data: level === "none" ? [] : [{ resource_key: menuKey, level }],
    error: null,
  });
}

/** 섹션 테이블은 메모리 DB 로, 나머지(rpc, auth, profiles)는 consoleTestKit 가짜로 보낸다. */
export function createSectionAdmin(state: KitState, db: SectionDb) {
  const base = createFakeAdmin(state);
  return {
    ...base,
    from: (table: string) =>
      table in db.tables
        ? {
            select: (columns?: string, options?: { count?: string }) =>
              new Builder(db, table, "select").select(columns, options),
            insert: (values: Row) => new Builder(db, table, "insert", values),
            update: (values: Row) => new Builder(db, table, "update", values),
            delete: () => new Builder(db, table, "delete"),
          }
        : base.from(table),
  };
}
