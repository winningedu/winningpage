// /api/admin/premium-designations/students/:id 의 자료 요약, 회차 만들기, 옵션 등록과 해제.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  queriesOn,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

// 감사 행까지 보려고 setup 의 감사 끄기를 되돌린다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";

let tables: Record<string, Respond> = {};
let fake: ReturnType<typeof createAdminFake>;

function setup(level: string | null = "edit", consoleKind = "none") {
  fake = createAdminFake({
    permissions: level ? [{ resource_key: "premiumDesignations", level }] : [],
    tables,
    rpcs: {
      fn_console_actor: () => ({
        data: [
          {
            kind: consoleKind,
            tenant_id: consoleKind === "none" ? null : "t1",
            teacher_id: null,
            class_ids: [],
            proxy_session_id: consoleKind === "hq_proxy" ? "s1" : null,
            must_change_password: false,
          },
        ],
        error: null,
      }),
    },
  });
  kit.admin = fake;
}

/** 응답 뒤에 적재되는 자동 감사 행. */
const auditRow = (expected: Record<string, unknown>) =>
  vi.waitFor(() =>
    expect(
      queriesOn(fake, "admin_access_logs").map((q) => argsOf(q, "insert")?.[0]),
    ).toEqual([expect.objectContaining(expected)]),
  );

const rows =
  (data: unknown): Respond =>
  () => ({ data, error: null });

beforeEach(() => {
  tables = {
    premium_designations: rows({ tenant: { school_year: 2031 } }),
    premium_rounds: rows([]),
  };
});

const call = (
  path: string,
  request: Parameters<typeof callRoute>[1] = {},
  studentId = STUDENT_ID,
) =>
  callRoute(
    {
      app,
      path: `/api/admin/premium-designations/students/${studentId}${path}`,
    },
    request,
  );

const emptyRound = (round: number) => ({
  round,
  roundId: null,
  status: null,
  materialCount: 0,
  lastUploadedAt: null,
});

const emptyItems = () => [
  { item: "내신결과 상담", rounds: [1, 2, 3, 4].map(emptyRound) },
  { item: "연간 성장결과", rounds: [emptyRound(1)] },
  { item: "수시카드 리포트", rounds: [emptyRound(1)] },
  { item: "수시면접", rounds: [emptyRound(1)] },
  { item: "자기소개서", rounds: [emptyRound(1)] },
  { item: "미술활동보고서", rounds: [emptyRound(1)] },
  { item: "첨삭 결과", rounds: [emptyRound(1)] },
];

describe("GET /summary 학생의 항목별 자료 요약", () => {
  test("학생 하나와 학년도로 걸러 읽고 숨긴 자료를 뺀 수를 DB 에서 센다", async () => {
    tables.premium_rounds = rows([
      {
        id: "r2",
        item: "내신결과 상담",
        round: 2,
        status: "등록",
        materials: [{ count: 3 }],
        latest: [{ created_at: "2031-07-01T09:00:00+00:00" }],
      },
    ]);
    setup("view");

    const res = await call("/summary");

    expect(res.status).toBe(200);
    const items = emptyItems();
    items[0]?.rounds.splice(1, 1, {
      round: 2,
      roundId: "r2",
      status: "등록",
      materialCount: 3,
      lastUploadedAt: "2031-07-01T09:00:00.000Z",
    } as never);
    expect(res.body).toEqual({ schoolYear: 2031, items });

    const query = firstQuery(fake, "premium_rounds");
    expect(argsOf(query, "select")?.[0]).toContain(
      "materials:premium_materials(count)",
    );
    expect(callsOf(query, "eq").map((c) => c.args)).toEqual([
      ["student_id", STUDENT_ID],
      ["school_year", 2031],
    ]);
    expect(callsOf(query, "is").map((c) => c.args)).toEqual([
      ["materials.hidden_at", null],
      ["latest.hidden_at", null],
    ]);
    expect(argsOf(query, "limit")).toEqual([1, { referencedTable: "latest" }]);
  });

  test("학년도를 주면 그 숫자를 그대로 쓴다", async () => {
    setup("view");
    const res = await call("/summary", { query: { schoolYear: "2029" } });
    expect(res.body).toEqual({ schoolYear: 2029, items: emptyItems() });
  });

  test("지정 기록이 없는 학생은 404", async () => {
    tables.premium_designations = rows(null);
    setup("view");
    const res = await call("/summary");
    expect(res.status).toBe(404);
    expect(fake.queries.map((q) => q.table)).not.toContain("premium_rounds");
  });

  test("메뉴 권한이 없는 직원은 403", async () => {
    setup(null);
    const res = await call("/summary");
    expect(res.status).toBe(403);
  });
});

const REGULAR = [1, 2, 3, 4]
  .map((round) => ({ item: "내신결과 상담", round }))
  .concat({ item: "연간 성장결과", round: 1 }, { item: "첨삭 결과", round: 1 });

const createRounds = (rounds: unknown = REGULAR) =>
  call("/rounds", { method: "POST", body: { schoolYear: 2031, rounds } });

const writes = () =>
  fake.queries.filter((q) =>
    q.calls.some((c) => ["upsert", "update", "delete"].includes(c.method)),
  );

describe("POST /rounds 정기 회차 만들기 (ADM-011)", () => {
  test("정기 6개를 넣고 이미 있는 회차는 건너뛴다. 두 번 눌러도 같다", async () => {
    setup();

    const res = await createRounds();
    await createRounds();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ schoolYear: 2031, items: emptyItems() });
    const upserts = fake.queries.flatMap((q) => callsOf(q, "upsert"));
    expect(upserts.map((c) => c.args)).toEqual(
      Array(2).fill([
        REGULAR.map((r) => ({
          student_id: STUDENT_ID,
          school_year: 2031,
          item: r.item,
          round: r.round,
          status: "등록",
        })),
        {
          onConflict: "student_id,school_year,item,round",
          ignoreDuplicates: true,
        },
      ]),
    );
  });

  test("만든 학생을 감사 로그에 남긴다", async () => {
    setup();
    await createRounds();
    await auditRow({
      action: "create",
      resource_key: "premiumDesignations",
      target_id: STUDENT_ID,
      profile_id: "admin-1",
    });
  });

  test.each([
    ["상수에 없는 항목", [{ item: "공지사항", round: 1 }]],
    ["옵션 항목", [{ item: "수시면접", round: 1 }]],
    ["내신 5회차", [{ item: "내신결과 상담", round: 5 }]],
    ["성장결과 2회차", [{ item: "연간 성장결과", round: 2 }]],
    ["회차 0", [{ item: "내신결과 상담", round: 0 }]],
    ["빈 목록", []],
  ])("%s 는 400 이고 쓰지 않는다", async (_name, rounds) => {
    setup();
    const res = await createRounds(rounds);
    expect(res.status).toBe(400);
    expect(writes()).toEqual([]);
  });

  test.each(["view", null])("권한이 %s 면 403", async (level) => {
    setup(level);
    const res = await createRounds();
    expect(res.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  test("콘솔 대행 중인 본사 관리자는 403", async () => {
    tables.proxy_sessions = rows({ reason: "read_only" });
    setup("edit", "hq_proxy");
    const res = await createRounds();
    expect(res.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  test("관리자가 아닌 선생님(컨설턴트)은 403", async () => {
    setup();
    const from = fake.from;
    kit.admin = {
      ...fake,
      from: (table: string) =>
        table === "profiles"
          ? {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { role: "user" },
                    error: null,
                  }),
                }),
              }),
            }
          : from(table),
    };
    const res = await createRounds();
    expect(res.status).toBe(403);
    expect(writes()).toEqual([]);
  });
});

const setOption = (status: string, item = "수시면접") =>
  call("/options", {
    method: "PUT",
    body: { schoolYear: 2031, item, status },
  });

describe("PUT /options 옵션 등록과 해제 (ADM-009)", () => {
  test("등록은 1회차 행을 만들거나 다시 등록으로 바꾼다", async () => {
    setup();

    const res = await setOption("등록");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ schoolYear: 2031, items: emptyItems() });
    const upserts = fake.queries.flatMap((q) => callsOf(q, "upsert"));
    expect(upserts.map((c) => c.args)).toEqual([
      [
        {
          student_id: STUDENT_ID,
          school_year: 2031,
          item: "수시면접",
          round: 1,
          status: "등록",
        },
        { onConflict: "student_id,school_year,item,round" },
      ],
    ]);
    await auditRow({ action: "update", target_id: STUDENT_ID });
  });

  test("해제는 그 행의 상태만 바꾸고 자료는 건드리지 않는다", async () => {
    tables.premium_rounds = rows([{ id: "r1" }]);
    setup();

    const res = await setOption("해제");

    expect(res.status).toBe(200);
    const [write, ...rest] = writes();
    expect(rest).toEqual([]);
    expect(write?.table).toBe("premium_rounds");
    expect(write && argsOf(write, "update")).toEqual([{ status: "해제" }]);
    expect(write && callsOf(write, "eq").map((c) => c.args)).toEqual([
      ["student_id", STUDENT_ID],
      ["school_year", 2031],
      ["item", "수시면접"],
      ["round", 1],
    ]);
  });

  test("신청한 적 없는 옵션의 해제는 404", async () => {
    setup();
    const res = await setOption("해제");
    expect(res.status).toBe(404);
  });

  test.each([
    ["정기 항목", "등록", "내신결과 상담"],
    ["상수에 없는 항목", "등록", "공지사항"],
    ["모르는 상태", "삭제", "수시면접"],
  ])("%s 는 400 이고 쓰지 않는다", async (_name, status, item) => {
    setup();
    const res = await setOption(status, item);
    expect(res.status).toBe(400);
    expect(writes()).toEqual([]);
  });

  test("보기 권한만 있으면 403", async () => {
    setup("view");
    const res = await setOption("등록");
    expect(res.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  test("콘솔 대행 중인 본사 관리자는 403", async () => {
    tables.proxy_sessions = rows({ reason: "read_only" });
    setup("edit", "hq_proxy");
    const res = await setOption("해제");
    expect(res.status).toBe(403);
    expect(writes()).toEqual([]);
  });
});
