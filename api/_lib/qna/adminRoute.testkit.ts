// 온라인문의 관리자 라우트 테스트용 상태 있는 가짜. adminRoute.testkit 의 기록형 가짜는 필터를 해석하지 않아
// "처음 숨긴 사람 유지", "처음 원문 유지" 같은 동작을 볼 수 없다. 여기는 표 몇 개를 메모리에 두고 eq, is, not, in, order, range, update 를 실제로 적용한다.
// 수정하면 updated_at 을 새 값으로 바꾼다(DB 트리거 fn_qna_posts_touch_updated_at 와 같다).

import type { Query, Respond, Result } from "#api/_lib/adminRoute.testkit.js";

export type Row = Record<string, unknown>;

export interface QnaStore {
  qna_posts: Row[];
  qna_attachments: Row[];
  profiles: Row[];
  admin_member_directory: Row[];
  app_settings: Row[];
  /** 다음 수정에 돌려줄 DB 오류. 한 번 쓰면 비운다. */
  updateError: { code: string; message: string } | null;
  clock: number;
}

export function createQnaStore(init: Partial<QnaStore> = {}): QnaStore {
  return {
    qna_posts: [],
    qna_attachments: [],
    profiles: [],
    admin_member_directory: [],
    app_settings: [],
    updateError: null,
    clock: 0,
    ...init,
  };
}

/** DB 가 돌려주는 모양의 updated_at 문자열. */
export function dbTime(tick: number): string {
  return `2026-12-01T00:00:${String(tick % 60).padStart(2, "0")}.123456+00:00`;
}

function matches(row: Row, call: Query["calls"][number]): boolean {
  const [column, a, b] = call.args as [string, unknown, unknown];
  if (call.method === "eq") return row[column] === a;
  if (call.method === "is") return row[column] === a;
  if (call.method === "not") return a === "is" && row[column] !== b;
  if (call.method === "in") return (a as unknown[]).includes(row[column]);
  return true;
}

function compare(left: unknown, right: unknown): number {
  if (left === right) return 0;
  return (left as number | string) < (right as number | string) ? -1 : 1;
}

function evaluate(
  store: QnaStore,
  table: keyof QnaStore,
  query: Query,
): Result {
  const rows = store[table] as Row[];
  const calls = query.calls;

  // 기본 키(key)가 겹치면 DB 처럼 23505 를 돌려준다. 새 행의 updated_at 은 DB 기본값처럼 채운다.
  const insert = calls.find((call) => call.method === "insert");
  if (insert) {
    const row = insert.args[0] as Row;
    if (rows.some((existing) => existing.key === row.key)) {
      return { data: null, error: { code: "23505", message: "duplicate" } };
    }
    store.clock += 1;
    const created = { ...row, updated_at: dbTime(store.clock) };
    rows.push(created);
    const single = calls.some((call) => call.method === "single");
    return { data: single ? created : [created], error: null };
  }
  let matched = rows.filter((row) => calls.every((call) => matches(row, call)));

  const update = calls.find((call) => call.method === "update");
  if (update) {
    if (store.updateError) {
      const error = store.updateError;
      store.updateError = null;
      return { data: null, error };
    }
    store.clock += 1;
    for (const row of matched) {
      Object.assign(row, update.args[0], { updated_at: dbTime(store.clock) });
    }
  }

  const select = calls.find((call) => call.method === "select");
  const count = matched.length;
  for (const order of [
    ...calls.filter((call) => call.method === "order"),
  ].reverse()) {
    const [column, options] = order.args as [string, { ascending?: boolean }?];
    const sign = options?.ascending === false ? -1 : 1;
    matched = [...matched].sort(
      (left, right) => sign * compare(left[column], right[column]),
    );
  }
  const range = calls.find((call) => call.method === "range");
  if (range) {
    const [from, to] = range.args as [number, number];
    matched = matched.slice(from, to + 1);
  }

  if (update && !select) return { data: null, error: null };
  const single = calls.some(
    (call) => call.method === "maybeSingle" || call.method === "single",
  );
  const wantsCount =
    (select?.args[1] as { count?: string } | undefined)?.count === "exact";
  return {
    data: single ? (matched[0] ?? null) : matched,
    error: null,
    ...(wantsCount ? { count } : {}),
  };
}

/** createAdminFake({ tables }) 에 그대로 넘긴다. */
export function qnaTables(store: QnaStore): Record<string, Respond> {
  const tables: Record<string, Respond> = {};
  for (const table of [
    "qna_posts",
    "qna_attachments",
    "profiles",
    "admin_member_directory",
    "app_settings",
  ] as const) {
    tables[table] = (query) => evaluate(store, table, query);
  }
  return tables;
}

let sequence = 0;

/** 테스트용 글 한 줄. 기본은 답변 전 이용 문의다. */
export function postRow(overrides: Row = {}): Row {
  sequence += 1;
  const id = `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
  return {
    id,
    number: sequence,
    author_id: "10000000-0000-4000-8000-000000000001",
    author_name: "홍길동",
    author_org: "한빛고",
    kind: "usage",
    org_name: null,
    org_type: null,
    contact_name: null,
    expected_users: null,
    title: "제목입니다",
    body: "본문입니다",
    is_secret: false,
    status: "waiting",
    answer_body: null,
    answered_at: null,
    answered_by: null,
    admin_memo: null,
    assignee_id: null,
    hidden_at: null,
    hidden_by: null,
    redacted_at: null,
    redacted_by: null,
    original_title: null,
    original_body: null,
    deleted_at: null,
    created_at: "2026-11-30T01:02:03.456789+00:00",
    updated_at: dbTime(0),
    ...overrides,
  };
}

/** 도입 문의 글. */
export function introRow(overrides: Row = {}): Row {
  return postRow({
    kind: "intro",
    status: "received",
    org_name: "한빛학원",
    org_type: "institution",
    contact_name: "박담당",
    expected_users: 30,
    ...overrides,
  });
}
