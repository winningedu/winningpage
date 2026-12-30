// /api/premium/notifications: 알림함(NOTI-007). 받은 알림만 최신순으로 쪽을 나눠 읽는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createRecorder,
  type Query,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const state = vi.hoisted(() => ({ userId: "", admin: null as unknown }));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({
    userId: state.userId,
    user: { id: state.userId },
    token: "t",
  }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.admin,
}));

import { app } from "#api/_routes/app.js";

type Row = Record<string, unknown>;

const STUDENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PARENT = "33333333-3333-4333-8333-333333333333";
const EARLY = "2026-03-01T00:00:00+00:00";
const LATE = "2026-05-01T00:00:00+00:00";

// 가짜가 쿼리에 건 거름, 정렬, 범위를 행에 그대로 적용한다. 범위 밖 정렬은 순서를 섞어 둔다.
const listIn = (value: unknown) =>
  String(value).replace(/[()]/g, "").split(",");
// 동의가 없는 학생이 있을 때의 or 조건. 다른 모양은 PostgREST 처럼 거절한다.
const MATERIAL_FILTER =
  /^notification_id\.not\.in\.\(([^()]*)\)(?:,student_id\.in\.\(([^()]*)\))?$/;

function answer(rows: Row[]): Respond {
  return (query: Query) => {
    let found = [...rows];
    const orders: { column: string; ascending: boolean }[] = [];
    let range: [number, number] | null = null;
    let single = false;
    let counted = false;
    let badFilter = "";
    for (const { method, args } of query.calls) {
      const [column, value, extra] = args as [string, unknown, unknown];
      if (method === "eq") found = found.filter((r) => r[column] === value);
      if (method === "is") found = found.filter((r) => r[column] === value);
      if (method === "in") {
        found = found.filter((r) => (value as unknown[]).includes(r[column]));
      }
      if (method === "not") {
        found = found.filter((r) => !listIn(extra).includes(String(r[column])));
      }
      if (method === "select") {
        counted = (value as { count?: string } | undefined)?.count === "exact";
      }
      if (method === "or") {
        const [matched, kinds = "", students = ""] =
          MATERIAL_FILTER.exec(String(column)) ?? [];
        if (!matched) badFilter = String(column);
        found = found.filter(
          (r) =>
            !listIn(kinds).includes(String(r.notification_id)) ||
            listIn(students).includes(String(r.student_id)),
        );
      }
      if (method === "order") {
        orders.push({ column, ...(value as { ascending: boolean }) });
      }
      if (method === "range") range = [Number(column), Number(value)];
      if (method === "maybeSingle") single = true;
    }
    found.sort((a, b) => {
      for (const { column, ascending } of orders) {
        const diff = String(a[column]).localeCompare(String(b[column]));
        if (diff !== 0) return ascending ? diff : -diff;
      }
      return 0;
    });
    if (badFilter) {
      return {
        data: null,
        error: { message: `or 조건을 읽지 못함: ${badFilter}` },
        count: null,
      };
    }
    if (single) return { data: found[0] ?? null, error: null };
    const data = range ? found.slice(range[0], range[1] + 1) : found;
    return { data, error: null, count: counted ? found.length : null };
  };
}

const notification = (id: string, over: Row = {}): Row => ({
  id,
  recipient_id: STUDENT,
  student_id: STUDENT,
  designation_id: `d-${over.student_id ?? STUDENT}`,
  notification_id: "N-01",
  content: `${id} 알림`,
  created_at: EARLY,
  ...over,
});

let tables: Record<string, Row[]>;
let inPeriod: boolean;
let consent: (student: unknown) => boolean;

beforeEach(() => {
  tables = {
    profiles: [{ id: STUDENT, member_type: "student", tenant_id: "t1" }],
    premium_designations: [
      {
        student_id: STUDENT,
        tenant_id: "t1",
        start_date: "2026-01-02",
        time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
        released_at: null,
      },
    ],
    premium_notifications: [],
  };
  state.userId = STUDENT;
  inPeriod = true;
  consent = () => true;
});

function get(query: Record<string, string> = {}) {
  const recorder = createRecorder(
    Object.fromEntries(
      Object.entries(tables).map(([name, rows]) => [name, answer(rows)]),
    ),
    {
      fn_premium_in_period: () => ({ data: inPeriod, error: null }),
      fn_local_date: () => ({ data: "2026-12-01", error: null }),
      fn_premium_parent_can_view: (args) => ({
        data: consent(args.p_student),
        error: null,
      }),
    },
  );
  state.admin = recorder;
  return callRoute({ app, path: "/api/premium/notifications" }, { query });
}

const idsOf = (res: { body: unknown }) =>
  (res.body as { items: { id: string }[] }).items.map((item) => item.id);

describe("알림함(NOTI-007)", () => {
  test("같은 시각의 21건이 두 쪽에서 빠지거나 겹치지 않는다", async () => {
    const ids = Array.from(
      { length: 21 },
      (_, index) => `n${String(index).padStart(2, "0")}`,
    );
    tables.premium_notifications = ids.map((id) => notification(id));

    const first = await get();
    const second = await get({ page: "2" });
    const past = await get({ page: "3" });

    expect(idsOf(first)).toHaveLength(20);
    expect([...idsOf(first), ...idsOf(second)]).toEqual([...ids].reverse());
    expect(past.body).toEqual({ items: [], total: 21 });
  });

  test("자기 알림만 최신순으로 받는다", async () => {
    tables.premium_notifications = [
      notification("old"),
      notification("new", { created_at: LATE, notification_id: "N-04" }),
      notification("theirs", { recipient_id: OTHER }),
    ];

    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          id: "new",
          notificationId: "N-04",
          content: "new 알림",
          createdAt: "2026-05-01T00:00:00.000Z",
        },
        {
          id: "old",
          notificationId: "N-01",
          content: "old 알림",
          createdAt: "2026-03-01T00:00:00.000Z",
        },
      ],
      total: 2,
    });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  test("컨설턴트도 자기 알림을 본다", async () => {
    tables.profiles = [
      {
        id: STUDENT,
        member_type: "teacher",
        tenant_id: "t1",
        tenants: { product_kind: "프리미엄" },
      },
    ];
    tables.premium_notifications = [
      notification("call", { student_id: OTHER, notification_id: "N-07" }),
    ];

    expect(idsOf(await get())).toEqual(["call"]);
  });

  test("이용이 끝난 학생과 회원이 아닌 사람은 거절한다", async () => {
    tables.premium_notifications = [notification("mine")];
    inPeriod = false;
    const ended = await get();
    tables.premium_designations = [];
    const stranger = await get();

    expect([ended.status, stranger.status]).toEqual([403, 403]);
    expect((ended.body as { code: string }).code).toBe("PREMIUM_ENDED");
  });

  test("DB 오류를 빈 목록으로 보이지 않는다", async () => {
    const recorder = createRecorder(
      {
        profiles: answer(tables.profiles ?? []),
        premium_designations: answer(tables.premium_designations ?? []),
        premium_notifications: () => ({
          data: null,
          error: { message: "boom" },
          count: null,
        }),
      },
      { fn_premium_in_period: () => ({ data: true, error: null }) },
    );
    state.admin = recorder;

    const res = await callRoute({ app, path: "/api/premium/notifications" });

    expect(res.status).toBe(500);
  });

  // 자녀 둘의 계약 학부모. 다른 자녀 덕에 입장은 되고, 첫 자녀의 알림만 가려야 한다.
  function asParent(first: Row, linked = true) {
    const designation = {
      tenant_id: "t1",
      start_date: "2026-01-02",
      time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
      released_at: null,
      contract_parent_id: PARENT,
    };
    state.userId = PARENT;
    tables.profiles = [
      { id: PARENT, member_type: "parent", tenant_id: null },
      { id: STUDENT, member_type: "student", tenant_id: "t1" },
      { id: OTHER, member_type: "student", tenant_id: "t1" },
    ];
    tables.premium_designations = [
      { ...designation, id: `d-${STUDENT}`, student_id: STUDENT, ...first },
      { ...designation, id: `d-${OTHER}`, student_id: OTHER },
    ];
    tables.parent_child_links = [STUDENT, OTHER]
      .filter((id) => linked || id !== STUDENT)
      .map((id) => ({ parent_id: PARENT, student_id: id, status: "approved" }));
    tables.premium_notifications = [
      notification("first", { recipient_id: PARENT }),
      notification("second", { recipient_id: PARENT, student_id: OTHER }),
    ];
  }

  test("계약 학부모가 바뀌면 그 학생의 알림은 이전 학부모에게 안 보인다", async () => {
    asParent({ contract_parent_id: "new-parent" });

    const res = await get();

    expect(idsOf(res)).toEqual(["second"]);
    expect(res.body).toMatchObject({ total: 1 });
  });

  test("연결이 해제된 학생의 알림은 학부모에게 안 보인다", async () => {
    asParent({}, false);

    expect(idsOf(await get())).toEqual(["second"]);
  });

  test("새로 지정돼도 지난 지정의 알림은 학부모에게 다시 보이지 않는다", async () => {
    asParent({});
    tables.premium_notifications?.push(
      notification("before", {
        recipient_id: PARENT,
        designation_id: "d-released",
      }),
    );

    const res = await get();

    expect(idsOf(res)).toEqual(["second", "first"]);
    expect(res.body).toMatchObject({ total: 2 });
  });

  test("선택 동의가 없으면 그 학생의 자료 도착 알림만 학부모에게 가린다", async () => {
    asParent({});
    consent = (student) => student !== STUDENT;
    const row = (id: string, kind: string, student = STUDENT) =>
      notification(id, {
        recipient_id: PARENT,
        student_id: student,
        notification_id: kind,
      });
    tables.premium_notifications = [
      row("a", "N-01"),
      row("b", "N-03"),
      row("c", "N-04"),
      row("d", "N-06"),
      row("e", "N-13"),
      row("f", "N-04", OTHER),
    ];

    expect(idsOf(await get())).toEqual(["f", "e", "b", "a"]);

    consent = () => false;
    expect(idsOf(await get())).toEqual(["e", "b", "a"]);
  });
});
