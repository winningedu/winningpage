// /api/admin/premium-designations 계약 검증. 쓰기는 DB 함수가 하므로 인자와 오류 매핑을 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  problemCode,
  type Query,
  queriesOn,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

// 열람 기록까지 보려고 setup 의 감사 끄기를 되돌린다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ admin: null as unknown }));

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/premium-designations${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let fake: ReturnType<typeof createAdminFake>;

function setup(level: string | null = "edit", key = "premiumDesignations") {
  fake = createAdminFake({
    permissions: level ? [{ resource_key: key, level }] : [],
    tables,
    rpcs,
  });
  kit.admin = fake;
}

const rows =
  (data: unknown, count?: number): Respond =>
  () => ({ data, error: null, count: count ?? null });

beforeEach(() => {
  tables = {};
  rpcs = {};
});

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";

const listRow = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  student_id: STUDENT_ID,
  tenant_id: "premium",
  start_date: "2026-03-01",
  end_date: "2026-12-31",
  time_zone: "Asia/Tokyo",
  released_at: null,
  version: 2,
  prev_tenant_id: null,
  student: { name: "김학생", tenant_id: "premium" },
  tenant: { name: "프리미엄" },
  ...over,
});

const item = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  studentId: STUDENT_ID,
  studentName: "김학생",
  tenantName: "프리미엄",
  startDate: "2026-03-01",
  endDate: "2026-12-31",
  timeZone: "Asia/Tokyo",
  releasedAt: null,
  version: 2,
  needsCleanup: false,
  restoreReason: null,
  classNeeded: false,
  ...over,
});

describe("GET / 지정 목록", () => {
  test("메뉴 권한이 없는 직원은 403 (ADM-015)", async () => {
    setup("edit", "members");
    const res = await callRoute(route(""));
    expect(res.status).toBe(403);
    expect(fake.queries.map((q) => q.table)).not.toContain(
      "premium_designations",
    );
  });

  test("DB 에서 탈퇴 계정을 빼고 20행씩 읽는다", async () => {
    tables = { premium_designations: rows([listRow()], 41) };
    setup("view");
    const res = await callRoute(route(""), { query: { page: "2" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [item()], total: 41 });
    const query = firstQuery(fake, "premium_designations");
    expect(argsOf(query, "range")).toEqual([20, 39]);
    expect(argsOf(query, "or")).toEqual([
      "is_active.is.null,is_active.eq.true",
      { referencedTable: "student" },
    ]);
    expect(callsOf(query, "order").map((c) => c.args)).toEqual([
      ["released_at", { ascending: false, nullsFirst: true }],
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  // 해제 기록 하나를 목록과 이력 조회가 함께 돌려주는 상황.
  const released = (studentTenant: string, prevTenant: string) => {
    const row = listRow({
      released_at: "2026-12-01T00:00:00+00:00",
      prev_tenant_id: prevTenant,
      student: { name: "김학생", tenant_id: studentTenant },
    });
    return rows([row], 1);
  };
  const releasedItem = {
    releasedAt: "2026-12-01T00:00:00.000Z",
  };

  test("해제됐는데 소속이 아직 프리미엄 기관이면 소속 정리 필요와 이유", async () => {
    tables = {
      premium_designations: released("premium", "old"),
      admin_access_logs: rows([
        { meta: { designation_id: "d1", after: { restore_error: "WC100" } } },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({
      items: [
        item({
          ...releasedItem,
          needsCleanup: true,
          restoreReason:
            "이전 기관에 올해 졸업 기록이 남아 있어 되돌리지 못했습니다.",
        }),
      ],
      total: 1,
    });
  });

  test("직전 소속으로 돌아갔는데 올해 반이 없으면 반 배정 필요", async () => {
    tables = {
      premium_designations: released("old", "old"),
      admin_access_logs: rows([]),
      student_enrollments: rows([
        {
          student_id: STUDENT_ID,
          tenant_id: "old",
          school_year: 2025,
          tenant: { school_year: 2026 },
        },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({
      items: [item({ ...releasedItem, classNeeded: true })],
      total: 1,
    });
  });

  test("올해 반이 있으면 반 배정 필요가 아니다", async () => {
    tables = {
      premium_designations: released("old", "old"),
      admin_access_logs: rows([]),
      student_enrollments: rows([
        {
          student_id: STUDENT_ID,
          tenant_id: "old",
          school_year: 2026,
          tenant: { school_year: 2026 },
        },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({ items: [item(releasedItem)], total: 1 });
  });

  test("다시 지정한 학생의 지난 기록에는 표시가 없다", async () => {
    let reads = 0;
    const list = released("premium", "old");
    tables = {
      premium_designations: (query) => {
        reads += 1;
        return reads === 1
          ? list(query)
          : {
              data: [
                { id: "d2", student_id: STUDENT_ID, released_at: null },
                {
                  id: "d1",
                  student_id: STUDENT_ID,
                  released_at: "2026-12-01T00:00:00+00:00",
                },
              ],
              error: null,
            };
      },
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({ items: [item(releasedItem)], total: 1 });
    expect(queriesOn(fake, "premium_designations")).toHaveLength(2);
  });
});

const ID = "22222222-2222-4222-8222-222222222222";

const detailRow = (parent: unknown) =>
  listRow({
    id: ID,
    phone: "010-1234-5678",
    birth_date: "2012-05-01",
    under14_consent: true,
    parent_share_consent: false,
    parent,
  });

describe("GET /:id 상세", () => {
  const get = () => callRoute(route("/:id"), { query: { id: ID } });

  test("접근 로그의 대상은 지정 기록이 아니라 학생이다", async () => {
    tables = { premium_designations: rows(detailRow(null)) };
    setup("view");
    await get();
    await vi.waitFor(() =>
      expect(
        queriesOn(fake, "admin_access_logs").flatMap((q) =>
          callsOf(q, "insert").map((call) => call.args[0]),
        ),
      ).toEqual([expect.objectContaining({ target_id: STUDENT_ID })]),
    );
  });

  test("휴대폰은 가리고 계약 학부모와 동의를 싣는다", async () => {
    tables = {
      premium_designations: rows(
        detailRow({ id: "p1", name: "박학부모", is_active: true }),
      ),
    };
    setup("view");
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ...item({ id: ID }),
      phone: "010-****-5678",
      birthDate: "2012-05-01",
      under14Consent: true,
      parentShareConsent: false,
      contractParent: { id: "p1", name: "박학부모" },
    });
  });

  test("비활성 학부모는 연결된 계약 학부모로 보이지 않는다", async () => {
    tables = {
      premium_designations: rows(
        detailRow({ id: "p1", name: null, is_active: false }),
      ),
    };
    setup("view");
    const res = await get();
    expect(res.body).toMatchObject({ contractParent: null });
  });

  test("없거나 탈퇴한 학생의 지정은 404", async () => {
    setup("view");
    const res = await get();
    expect(res.status).toBe(404);
    expect(argsOf(firstQuery(fake, "premium_designations"), "or")).toEqual([
      "is_active.is.null,is_active.eq.true",
      { referencedTable: "student" },
    ]);
  });

  test("수정 화면이 쓰는 원본 휴대폰은 열람 기록을 남기고 준다", async () => {
    tables = {
      premium_designations: rows({
        student_id: STUDENT_ID,
        phone: "010-1234-5678",
      }),
    };
    setup("view");
    const res = await callRoute(route("/:id/contact"), { query: { id: ID } });
    expect(res.body).toEqual({ phone: "010-1234-5678" });
    await vi.waitFor(() =>
      expect(
        fake.queries.find((q) => q.table === "admin_access_logs")?.calls,
      ).toContainEqual(
        expect.objectContaining({
          method: "insert",
          args: [
            expect.objectContaining({
              action: "unmask",
              target_id: STUDENT_ID,
            }),
          ],
        }),
      ),
    );
  });
});

describe("GET /students 지정할 회원 검색", () => {
  test("탈퇴하지 않은 학생을 이름과 번호로 찾고 연락처를 가려 준다", async () => {
    tables = {
      profiles: rows(
        [
          {
            id: STUDENT_ID,
            name: "김학생",
            phone: "010-1234-5678",
            email: "student@example.com",
            student_profiles: { grade: "고2" },
          },
        ],
        1,
      ),
    };
    setup("view");
    const res = await callRoute(route("/students"), { query: { q: "5678" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          id: STUDENT_ID,
          name: "김학생",
          phone: "010-****-5678",
          email: expect.not.stringContaining("student@"),
          grade: "고2",
        },
      ],
      total: 1,
    });
    const query = queriesOn(fake, "profiles").at(-1) as Query;
    expect(argsOf(query, "eq")).toEqual(["member_type", "student"]);
    expect(callsOf(query, "or").map((c) => c.args[0])).toEqual([
      "is_active.is.null,is_active.eq.true",
      expect.stringMatching(/^name\.imatch\..*phone\.match\./),
    ]);
    expect(argsOf(query, "range")).toEqual([0, 19]);
  });

  test("검색어가 없으면 회원을 읽지 않는다", async () => {
    setup("view");
    const res = await callRoute(route("/students"), { query: { q: "  " } });
    expect(res.body).toEqual({ items: [], total: 0 });
    // 관리자 판정의 profiles 읽기 하나뿐이다.
    expect(queriesOn(fake, "profiles")).toHaveLength(1);
  });
});

describe("GET /students/:id/parents 승인 연결 학부모", () => {
  test("승인된 연결 중 탈퇴하지 않은 학부모만 준다", async () => {
    tables = {
      parent_child_links: rows([{ parent_id: "p1" }]),
      profiles: rows([{ id: "p1", name: "김부모", phone: "010-9999-8888" }]),
    };
    setup("view");
    const res = await callRoute(route(`/students/${STUDENT_ID}/parents`), {
      query: { id: STUDENT_ID },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [{ id: "p1", name: "김부모", phone: "010-****-8888" }],
      total: 1,
    });
    const links = firstQuery(fake, "parent_child_links");
    expect(callsOf(links, "eq").map((c) => c.args)).toEqual([
      ["student_id", STUDENT_ID],
      ["status", "approved"],
    ]);
    const parents = queriesOn(fake, "profiles").at(-1) as Query;
    expect(argsOf(parents, "in")).toEqual(["id", ["p1"]]);
    expect(argsOf(parents, "or")).toEqual([
      "is_active.is.null,is_active.eq.true",
    ]);
  });
});

describe("GET /classes 지정할 반", () => {
  test("프리미엄 기관의 올해 반 중 담당 선생님이 있는 반만 준다", async () => {
    tables = {
      tenants: rows([{ id: "t1", name: "프리미엄", school_year: 2026 }]),
      classes: rows([
        {
          id: "c1",
          tenant_id: "t1",
          name: "A반",
          grade: "고1",
          group: null,
        },
      ]),
    };
    setup("view");
    const res = await callRoute(route("/classes"));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          tenantId: "t1",
          tenantName: "프리미엄",
          classId: "c1",
          className: "A반",
          groupName: null,
          grade: "고1",
        },
      ],
      total: 1,
    });
    expect(argsOf(firstQuery(fake, "tenants"), "eq")).toEqual([
      "product_kind",
      "프리미엄",
    ]);
    const classes = firstQuery(fake, "classes");
    // 지운 그룹의 반은 조회 조건에서 뺀다. 그룹이 없는 반은 남는다.
    expect(callsOf(classes, "or").map((c) => c.args)).toEqual([
      ["and(tenant_id.eq.t1,school_year.eq.2026)"],
      ["group_id.is.null,group.not.is.null"],
    ]);
    expect(argsOf(classes, "select")?.[0]).toContain(
      "teacher_class_assignments!inner(teachers!inner(",
    );
    expect(callsOf(classes, "eq").map((c) => c.args)).toContainEqual([
      "teacher_class_assignments.teachers.status",
      "active",
    ]);
    expect(callsOf(classes, "is").map((c) => c.args)).toEqual([
      ["teacher_class_assignments.teachers.deleted_at", null],
      ["group.deleted_at", null],
    ]);
  });
});

const TENANT_ID = "33333333-3333-4333-8333-333333333333";
const CLASS_ID = "44444444-4444-4444-8444-444444444444";
const PARENT_ID = "55555555-5555-4555-8555-555555555555";

const input = (over: Record<string, unknown> = {}) => ({
  studentId: STUDENT_ID,
  tenantId: TENANT_ID,
  classId: CLASS_ID,
  grade: "고1",
  startDate: "2026-03-01",
  endDate: "2026-12-31",
  timeZone: "Asia/Tokyo",
  phone: " 010-1234-5678 ",
  birthDate: null,
  contractParentId: null,
  under14Consent: false,
  parentShareConsent: true,
  ...over,
});

const post = (path: string, body: unknown) =>
  callRoute(route(path), { method: "POST", body });

describe("POST / 지정 (ADM-001)", () => {
  test("DB 함수에 작업자와 IP 를 실어 한 번 부르고 201 을 준다", async () => {
    rpcs = { fn_premium_designate: () => ({ data: ID, error: null }) };
    setup();
    const res = await callRoute(route(""), {
      method: "POST",
      body: input(),
      headers: { "x-forwarded-for": "203.0.113.7" },
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: ID });
    expect(fake.rpcCalls).toEqual([
      {
        name: "fn_premium_designate",
        args: {
          p_actor: "admin-1",
          p_ip: "203.0.113.7",
          p_student: STUDENT_ID,
          p_tenant: TENANT_ID,
          p_class: CLASS_ID,
          p_grade: "고1",
          p_start: "2026-03-01",
          p_end: "2026-12-31",
          p_time_zone: "Asia/Tokyo",
          p_phone: "010-1234-5678",
          p_birth_date: null,
          p_contract_parent: null,
          p_under14_consent: false,
          p_parent_share_consent: true,
        },
      },
    ]);
    // 감사 로그는 DB 함수가 남긴다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queriesOn(fake, "admin_access_logs")).toEqual([]);
  });

  test("보기 권한만 있으면 403 (ADM-015)", async () => {
    setup("view");
    const res = await post("", input());
    expect(res.status).toBe(403);
    expect(fake.rpcCalls).toEqual([]);
  });

  test.each([
    ["학년 안 고름", { grade: "" }],
    ["시작일 없음", { startDate: undefined }],
    ["종료일 없음", { endDate: "" }],
    ["시간대 없음", { timeZone: undefined }],
    ["휴대폰 없음", { phone: "  " }],
    ["휴대폰이 아닌 번호", { phone: "02-123-4567" }],
    ["자릿수가 모자란 휴대폰", { phone: "010-123" }],
    ["종료일이 시작일보다 앞", { endDate: "2026-02-28" }],
  ])("%s 이면 400 이고 저장하지 않는다", async (_name, over) => {
    setup();
    const res = await post("", input(over));
    expect(res.status).toBe(400);
    expect(fake.rpcCalls).toEqual([]);
  });

  test.each([
    ["WC190", "premium_invalid_input", 400, "PREMIUM_INVALID_INPUT"],
    ["WC190", "premium_inactive_account", 409, "PREMIUM_INACTIVE_ACCOUNT"],
    ["WC190", "premium_parent_not_linked", 409, "PREMIUM_PARENT_NOT_LINKED"],
    ["WC191", "premium_tenant_invalid", 400, "PREMIUM_TENANT_INVALID"],
    ["WC191", "premium_class_invalid", 400, "PREMIUM_CLASS_INVALID"],
    ["WC192", "", 409, "PREMIUM_ALREADY_DESIGNATED"],
    ["WC193", "", 400, "PREMIUM_GRADE_NOT_ALLOWED"],
    ["WC094", "", 400, "NOT_STUDENT"],
    ["WC077", "", 409, "NUMBER_TAKEN"],
    ["WC080", "", 400, "GROUP_NOT_REGISTERED"],
    ["WC096", "", 409, "PHONE_TAKEN"],
    ["23505", "", 409, "PHONE_TAKEN"],
    [
      "23503",
      'violates foreign key constraint "premium_designations_contract_parent_id_fkey"',
      409,
      "PREMIUM_PARENT_NOT_LINKED",
    ],
    ["40P01", "", 409, "TRY_AGAIN"],
    ["XX000", "boom", 500, "INTERNAL_ERROR"],
  ])("DB 오류 %s %s 는 %i %s", async (code, message, status, expected) => {
    rpcs = {
      fn_premium_designate: () => ({ data: null, error: { code, message } }),
    };
    setup();
    const res = await post("", input());
    expect(res.status).toBe(status);
    expect(problemCode(res.body)).toBe(expected);
  });

  test("지정한 뒤 알림톡을 보내되 벤더 응답을 기다리지 않고 201 이다", async () => {
    outbound.fetch.mockReset().mockReturnValue(new Promise(() => {}));
    rpcs = { fn_premium_designate: () => ({ data: ID, error: null }) };
    tables = {
      premium_notifications: rows([
        {
          recipient_id: STUDENT_ID,
          student_id: STUDENT_ID,
          designation_id: ID,
          notification_id: "N-01",
          event_key: `N-01:${STUDENT_ID}:${ID}`,
        },
      ]),
      profiles: rows({ name: "김학생" }),
      premium_designations: rows({
        phone: "01000000001",
        start_date: "2026-03-01",
        end_date: "2026-12-31",
      }),
    };
    setup();
    expect((await post("", input())).status).toBe(201);
    await vi.waitFor(() => expect(outbound.fetch).toHaveBeenCalledTimes(1));
    const sent = new URLSearchParams(outbound.fetch.mock.calls[0]?.[1].body);
    expect(sent.get("receiver_1")).toBe("01000000001");
    expect(sent.get("tpl_code")).toBe("winning");
    expect(sent.get("message_1")).toContain("김학생 학생이");
    expect(sent.get("message_1")).toContain("2026년 12월 31일");
  });

  test("반이 맞지 않으면 학년까지 확인하라고 안내한다", async () => {
    rpcs = {
      fn_premium_designate: () => ({
        data: null,
        error: { code: "WC191", message: "premium_class_invalid" },
      }),
    };
    setup();
    const res = await post("", input());
    expect(res.body).toMatchObject({
      detail: "담당 선생님이 있고 학년이 맞는 올해 반을 골라 주십시오.",
    });
  });

  test("옛 기관에 올해 졸업 기록이 남으면 넘김을 안내한다", async () => {
    rpcs = {
      fn_premium_designate: () => ({
        data: null,
        error: { code: "WC100", message: "" },
      }),
    };
    setup();
    const res = await post("", input());
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      detail:
        "옛 기관에 올해 졸업 기록이 남아 있어 프리미엄 기관의 학년도를 넘긴 뒤 지정할 수 있습니다",
    });
  });
});

const change = (over: Record<string, unknown> = {}) => ({
  version: 2,
  startDate: "2026-03-01",
  endDate: "2027-02-28",
  timeZone: "Asia/Tokyo",
  phone: "010-1234-5678",
  birthDate: "2012-05-05",
  contractParentId: PARENT_ID,
  under14Consent: true,
  parentShareConsent: false,
  ...over,
});

const put = (body: unknown) =>
  callRoute(route(`/${ID}`), { method: "PUT", query: { id: ID }, body });

describe("생년월일은 지정 시간대의 오늘까지다", () => {
  // UTC 로는 6월 30일, Asia/Tokyo 로는 7월 1일인 순간.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-30T20:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("그 시간대의 오늘은 받는다", async () => {
    rpcs = { fn_premium_designate: () => ({ data: ID, error: null }) };
    setup();
    const res = await post(
      "",
      input({
        birthDate: "2026-07-01",
        under14Consent: true,
        phone: "010 1234 5678",
      }),
    );
    expect(res.status).toBe(201);
  });

  test.each([
    ["지정", () => post("", input({ birthDate: "2026-07-02" }))],
    ["수정", () => put(change({ birthDate: "2026-07-02" }))],
  ])("%s 에서 뒤의 날짜는 400 이고 저장하지 않는다", async (_name, send) => {
    setup();
    const res = await send();
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "PREMIUM_INVALID_INPUT",
      detail: "생년월일은 오늘보다 뒤일 수 없습니다.",
    });
    expect(fake.rpcCalls).toEqual([]);
  });
});

describe("14세 미만은 보호자의 서면 동의가 있어야 지정한다", () => {
  // UTC 로는 6월 30일, Asia/Tokyo 로는 7월 1일인 순간.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-30T20:00:00Z"));
    rpcs = {
      fn_premium_designate: () => ({ data: ID, error: null }),
      fn_premium_update: () => ({ data: 3, error: null }),
    };
    setup();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // 2012-07-02 생은 도쿄의 오늘(2026-07-01)에 아직 13세다.
  const young = { birthDate: "2012-07-02", under14Consent: false };

  test.each([
    ["지정", () => post("", input(young))],
    ["수정", () => put(change(young))],
  ])("%s 에서 동의 없이는 400 이고 저장하지 않는다", async (_name, send) => {
    const res = await send();
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "PREMIUM_INVALID_INPUT",
      detail:
        "14세 미만 학생은 보호자의 서면 동의를 확인해야 지정할 수 있습니다.",
    });
    expect(fake.rpcCalls).toEqual([]);
  });

  test.each([
    ["서면 동의가 있으면", 201, { ...young, under14Consent: true }],
    ["14번째 생일 당일은", 201, { birthDate: "2012-07-01" }],
    ["생년월일이 비면", 201, { birthDate: null }],
    [
      "아직 6월 30일인 시간대에서는 같은 생일도",
      400,
      { birthDate: "2012-07-01", timeZone: "America/New_York" },
    ],
  ])("%s %i", async (_name, status, over) => {
    expect((await post("", input(over))).status).toBe(status);
  });

  test.each([
    ["2026-02-28T03:00:00Z", 400],
    ["2026-03-01T03:00:00Z", 201],
  ])("02-29 생은 평년의 03-01 부터 14세다 (%s)", async (now, status) => {
    vi.setSystemTime(new Date(now));
    const res = await post("", input({ birthDate: "2012-02-29" }));
    expect(res.status).toBe(status);
  });
});

describe("PUT /:id 기간, 계약 학부모, 동의 수정 (ADM-003, COM-007)", () => {
  test("읽은 version 으로 DB 함수를 부르고 새 version 을 준다", async () => {
    rpcs = { fn_premium_update: () => ({ data: 3, error: null }) };
    setup();
    const res = await put(change());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ version: 3 });
    expect(fake.rpcCalls).toEqual([
      {
        name: "fn_premium_update",
        args: {
          p_actor: "admin-1",
          p_ip: null,
          p_designation: ID,
          p_version: 2,
          p_start: "2026-03-01",
          p_end: "2027-02-28",
          p_time_zone: "Asia/Tokyo",
          p_phone: "010-1234-5678",
          p_birth_date: "2012-05-05",
          p_contract_parent: PARENT_ID,
          p_under14_consent: true,
          p_parent_share_consent: false,
        },
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queriesOn(fake, "admin_access_logs")).toEqual([]);
  });

  test.each([
    ["WC194", "", 409, "VERSION_CONFLICT"],
    ["WC195", "premium_change_not_allowed", 409, "PREMIUM_CHANGE_NOT_ALLOWED"],
    ["WC190", "premium_inactive_account", 409, "PREMIUM_INACTIVE_ACCOUNT"],
    ["P0002", "", 404, "NOT_FOUND"],
  ])("DB 오류 %s %s 는 %i %s", async (code, message, status, expected) => {
    rpcs = {
      fn_premium_update: () => ({ data: null, error: { code, message } }),
    };
    setup();
    const res = await put(change());
    expect(res.status).toBe(status);
    expect(problemCode(res.body)).toBe(expected);
  });

  test("version 이 없으면 400 이고 저장하지 않는다", async () => {
    setup();
    const res = await put(change({ version: undefined }));
    expect(res.status).toBe(400);
    expect(fake.rpcCalls).toEqual([]);
  });

  test("보기 권한만 있으면 403 (ADM-015)", async () => {
    setup("view");
    expect((await put(change())).status).toBe(403);
    expect(fake.rpcCalls).toEqual([]);
  });
});

describe("콘솔 대행 중인 본사 관리자는 지정을 바꾸지 못한다", () => {
  beforeEach(() => {
    tables.proxy_sessions = rows({ reason: "read_only" });
    rpcs.fn_console_actor = () => ({
      data: [{ kind: "hq_proxy", tenant_id: "t1", proxy_session_id: "s1" }],
      error: null,
    });
    setup();
  });

  test.each([
    ["지정", () => post("", input())],
    ["수정", () => put(change())],
    [
      "해제",
      () =>
        callRoute(route(`/${ID}/release`), {
          method: "POST",
          query: { id: ID },
          body: { version: 2 },
        }),
    ],
  ])("%s 요청은 403 이고 저장하지 않는다", async (_name, send) => {
    const res = await send();
    expect(res.status).toBe(403);
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(["fn_console_actor"]);
  });
});

describe("POST /:id/release 해제 (ADM-003)", () => {
  const release = (body: unknown = { version: 2 }) =>
    callRoute(route(`/${ID}/release`), {
      method: "POST",
      query: { id: ID },
      body,
    });
  const done = (restore_error: string | null, class_needed: boolean) => ({
    data: [{ restore_error, class_needed }],
    error: null,
  });

  test("되돌리기 거절 이유와 반 배정 필요를 싣고 감사 행은 더 남기지 않는다", async () => {
    rpcs = { fn_premium_release: () => done("WC077", false) };
    setup();
    const res = await release();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      restoreError: "WC077",
      restoreReason: "이전 번호를 다른 학생이 쓰고 있어 되돌리지 못했습니다.",
      classNeeded: false,
    });
    expect(fake.rpcCalls).toEqual([
      {
        name: "fn_premium_release",
        args: {
          p_actor: "admin-1",
          p_ip: null,
          p_designation: ID,
          p_version: 2,
        },
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queriesOn(fake, "admin_access_logs")).toEqual([]);
  });

  test("교착이면 한 번 더 부른다", async () => {
    let calls = 0;
    rpcs = {
      fn_premium_release: () =>
        ++calls === 1
          ? { data: null, error: { code: "40P01", message: "deadlock" } }
          : done(null, true),
    };
    setup();
    const res = await release();
    expect(res.body).toEqual({
      restoreError: null,
      restoreReason: null,
      classNeeded: true,
    });
    expect(fake.rpcCalls).toHaveLength(2);
  });

  test.each([
    ["WC194", 409, "VERSION_CONFLICT", 1],
    ["WC195", 409, "PREMIUM_CHANGE_NOT_ALLOWED", 1],
    ["P0002", 404, "NOT_FOUND", 1],
    ["40P01", 409, "TRY_AGAIN", 2],
  ])("DB 오류 %s 는 %i %s", async (code, status, expected, calls) => {
    rpcs = {
      fn_premium_release: () => ({
        data: null,
        error: { code, message: "" },
      }),
    };
    setup();
    const res = await release();
    expect(res.status).toBe(status);
    expect(problemCode(res.body)).toBe(expected);
    expect(fake.rpcCalls).toHaveLength(calls);
  });

  test("version 이 없으면 400, 보기 권한만 있으면 403 (ADM-015)", async () => {
    setup();
    expect((await release({})).status).toBe(400);
    setup("view");
    expect((await release()).status).toBe(403);
    expect(fake.rpcCalls).toEqual([]);
  });
});
