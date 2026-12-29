// GET /api/premium/my-services: 학생 본인과 계약 학부모의 MY서비스.

import { premiumChildrenSchema } from "@winning/shared/premium/children.js";
import { premiumMyServicesSchema } from "@winning/shared/premium/myServices.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ userId: "", db: null as unknown }));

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
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { premium } from "#api/_routes/premium/app.js";

const app = createRootApp().route("/api/premium", premium);

const STUDENT_1 = "00000000-0000-4000-8000-000000000001";
const STUDENT_2 = "00000000-0000-4000-8000-000000000002";

const profile = (id: string, member_type: string, name: string) => ({
  id,
  member_type,
  name,
  tenant_id: member_type === "student" ? "premium-1" : null,
});
const designation = (
  studentId: string,
  parentId: string,
  timeZone: string,
) => ({
  student_id: studentId,
  contract_parent_id: parentId,
  tenant_id: "premium-1",
  start_date: "2026-01-02",
  end_date: "2026-05-31",
  time_zone: timeZone,
  released_at: null,
});

let db: FakeDb;
let consented: boolean;

beforeEach(() => {
  // 6월 1일을 앞둔 때라 서울은 4월 2일, 로스앤젤레스는 4월 1일이다.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-04-01T18:00:00Z") });
  consented = true;
  db = createFakeDb({
    tables: {
      profiles: [
        profile(STUDENT_1, "student", "김하나"),
        profile(STUDENT_2, "student", "이두리"),
        profile("parent-1", "parent", ""),
        profile("parent-2", "parent", "이부모"),
        profile("parent-3", "parent", "박부모"),
      ],
      premium_designations: [
        designation(STUDENT_1, "parent-1", "Asia/Seoul"), // tz-literal-ok: 지정 기록의 시간대 값
        designation(STUDENT_2, "parent-2", "America/Los_Angeles"), // tz-literal-ok: 지정 기록의 시간대 값
      ],
      parent_child_links: [
        ["parent-1", STUDENT_1],
        ["parent-2", STUDENT_2],
        // 승인됐지만 계약 학부모가 아니다.
        ["parent-3", STUDENT_1],
      ].map(([parent_id, student_id]) => ({
        parent_id,
        student_id,
        status: "approved",
      })),
      // 지정 시작일보다 먼저 완성한 결과다.
      diagnosis_reports: [
        {
          attempt_id: "d1",
          profile_id: STUDENT_1,
          created_at: "2025-11-01T00:00:00Z",
        },
      ],
      selfeval_sessions: [
        {
          id: "e1",
          profile_id: STUDENT_1,
          status: "in_progress",
          created_at: "2026-03-01T00:00:00Z",
          updated_at: "2026-03-01T00:00:00Z",
        },
      ],
      premium_consult_requests: [],
    },
    rpcs: {
      fn_premium_in_period: () => true,
      fn_premium_parent_can_view: () => consented,
      fn_local_date: () => "2026-06-01",
    },
  });
  state.db = createFakeSupabase(db);
});

afterEach(() => {
  vi.useRealTimers();
});

async function get(userId: string, query = "") {
  state.userId = userId;
  const res = await app.request(`/api/premium/my-services${query}`);
  return { status: res.status, body: await res.json() };
}

const parsed = async (userId: string, query = "") => {
  const r = await get(userId, query);
  expect(r.status).toBe(200);
  return premiumMyServicesSchema.parse(r.body);
};

describe("GET /api/premium/my-services", () => {
  test("학생은 이용 기간, 서비스 상태, 지정 전에 완성한 리포트를 받는다", async () => {
    const body = await parsed(STUDENT_1);

    expect(body).toMatchObject({
      student: { name: "김하나" },
      period: { startDate: "2026-01-02", endDate: "2026-05-31" },
      renewalRequested: false,
      progress: {
        diagnosis: "done",
        selfeval: "in_progress",
        goal: "not_started",
      },
      reports: [{ service: "diagnosis", id: "d1" }],
    });
  });

  test("선택 동의한 계약 학부모는 학생과 같은 상태와 리포트를 본다", async () => {
    const mine = await parsed(STUDENT_1);

    const { renewalRequested: _, ...shared } = mine;
    expect(await parsed("parent-1", `?studentId=${STUDENT_1}`)).toEqual(shared);
  });

  test("선택 동의가 없으면 이용 기간만 있고 상태와 리포트 항목이 없다", async () => {
    consented = false;

    const r = await get("parent-1", `?studentId=${STUDENT_1}`);

    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["dday", "period", "student"]);
  });

  test.each([
    [true, ["dday", "period", "progress", "reports", "student"]],
    [false, ["dday", "period", "student"]],
  ])(
    "학부모 응답에는 재등록 요청 여부가 없다(동의 %s)",
    async (agreed, keys) => {
      consented = agreed;
      db.tables.premium_consult_requests = [
        { id: 1, student_id: STUDENT_1, service: "재등록", status: "new" },
      ];

      const r = await get("parent-1", `?studentId=${STUDENT_1}`);

      expect(Object.keys(r.body).sort()).toEqual(keys);
    },
  );

  test("지정이 한 번 더 있었으면 지금 열람 구간의 리포트만 보이고 상태는 없다", async () => {
    // DB 는 구간 전체가 지금 지정과 동의 안일 때만 연다.
    db.rpcs.fn_premium_parent_can_view = (args) =>
      String(args.p_from) >= "2026-01-02";
    db.tables.diagnosis_reports?.push({
      attempt_id: "d2",
      profile_id: STUDENT_1,
      created_at: "2026-03-02T00:00:00Z",
    });

    const body = await parsed("parent-1", `?studentId=${STUDENT_1}`);

    expect(body.progress).toBeUndefined();
    expect(body.reports).toMatchObject([{ service: "diagnosis", id: "d2" }]);
  });

  test("목표 설정 시각이 행 생성보다 일러도 동의한 학부모에게 목표관리 리포트가 보인다", async () => {
    // 실제 SQL 처럼 뒤집힌 구간은 닫는다. 앱 시계(onboarded_at)와 DB 시계(created_at)는 어긋날 수 있다.
    db.rpcs.fn_premium_parent_can_view = (args) =>
      Date.parse(String(args.p_from)) <= Date.parse(String(args.p_to));
    db.tables.goal_students = [
      {
        profile_id: STUDENT_1,
        status: "active",
        created_at: "2026-03-02T00:00:01Z",
        onboarded_at: "2026-03-02T00:00:00Z",
      },
    ];

    const body = await parsed("parent-1", `?studentId=${STUDENT_1}`);

    expect(body.reports).toContainEqual({
      service: "goal",
      id: null,
      completedAt: "2026-03-02T00:00:00Z",
      stage: "result",
    });
  });

  test("연결이 끊긴 계약 학부모는 다음 요청부터 막힌다", async () => {
    db.tables.parent_child_links = [];

    const r = await get("parent-1", `?studentId=${STUDENT_1}`);

    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_NOT_MEMBER");
  });

  test("계약 학부모가 아닌 승인된 학부모는 403 이다", async () => {
    expect((await get("parent-3", `?studentId=${STUDENT_1}`)).status).toBe(403);
  });

  test("남의 학생 id 는 학생에게도 학부모에게도 404 다", async () => {
    expect((await get(STUDENT_1, `?studentId=${STUDENT_2}`)).status).toBe(404);
    expect((await get("parent-1", `?studentId=${STUDENT_2}`)).status).toBe(404);
  });

  test("같은 순간에도 지정 시간대가 다르면 남은 날수가 다르고 60일 전부터 싣는다", async () => {
    const seoul = await parsed(STUDENT_1);
    const losAngeles = await parsed(STUDENT_2);

    expect(seoul.dday).toBe(59);
    expect(losAngeles.dday).toBe(60);
  });

  test.each([
    ["2026-03-31T12:00:00Z", null],
    ["2026-04-01T12:00:00Z", 60],
    ["2026-05-30T15:00:00Z", 0],
  ])("%s 의 남은 날수는 %s", async (now, dday) => {
    vi.setSystemTime(new Date(now));

    expect((await parsed(STUDENT_1)).dday).toBe(dday);
  });

  test("종료 뒤의 학생은 403 이다", async () => {
    db.rpcs.fn_premium_in_period = () => false;

    const r = await get(STUDENT_1);

    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_ENDED");
  });

  test.each([
    ["new", true],
    ["done", false],
  ])("재등록 상담 행의 상태가 %s 면 보낸 상태는 %s", async (status, sent) => {
    db.tables.premium_consult_requests = [
      { id: 1, student_id: STUDENT_1, service: "재등록", status },
      { id: 2, student_id: STUDENT_1, service: "면접", status: "new" },
      { id: 3, student_id: STUDENT_2, service: "재등록", status: "new" },
    ];

    expect((await parsed(STUDENT_1)).renewalRequested).toBe(sent);
  });
});

// 설계 리포트까지만 있는 세션. 날짜는 설계 리포트의 저장 시각이다.
describe("GET /api/premium/my-services 설계 리포트만 있는 세션", () => {
  const performanceSession = (
    id: string,
    status: string,
    profileId = STUDENT_1,
  ) => ({
    id,
    profile_id: profileId,
    status,
    created_at: "2026-03-01T00:00:00Z",
    updated_at: "2026-03-20T00:00:00Z",
  });
  const performanceDesign = (sessionId: string, savedAt: string) => ({
    id: `r-${sessionId}`,
    session_id: sessionId,
    report_type: "design",
    created_at: "2026-03-01T00:00:00Z",
    updated_at: savedAt,
  });

  test("수행평가는 설계 저장 시각으로 최신순에 섞이고 완료한 세션은 한 번만 나온다", async () => {
    db.tables.performance_sessions = [
      performanceSession("p-design", "in_progress"),
      performanceSession("p-done", "completed"),
    ];
    db.tables.performance_reports = [
      performanceDesign("p-design", "2026-03-25T00:00:00Z"),
      performanceDesign("p-done", "2026-03-02T00:00:00Z"),
    ];

    const body = await parsed(STUDENT_1);

    expect(body.reports).toEqual([
      {
        service: "performance",
        id: "p-design",
        completedAt: "2026-03-25T00:00:00Z",
        stage: "design",
      },
      {
        service: "performance",
        id: "p-done",
        completedAt: "2026-03-20T00:00:00Z",
        stage: "result",
      },
      {
        service: "diagnosis",
        id: "d1",
        completedAt: "2025-11-01T00:00:00Z",
        stage: "result",
      },
    ]);
  });

  test.each(["draft", "in_progress", "archived"])(
    "심화탐구는 %s 세션도 설계 리포트가 있으면 설계 저장 시각으로 나온다",
    async (status) => {
      db.tables.inquiry_sessions = [
        {
          id: "i-design",
          profile_id: STUDENT_1,
          status,
          design_report_id: "design-1",
          created_at: "2026-03-01T00:00:00Z",
          updated_at: "2026-03-20T00:00:00Z",
        },
      ];
      db.tables.inquiry_reports = [
        {
          id: "design-1",
          profile_id: STUDENT_1,
          created_at: "2026-03-04T00:00:00Z",
        },
      ];

      const body = await parsed(STUDENT_1);

      expect(body.reports?.[0]).toEqual({
        service: "inquiry",
        id: "i-design",
        completedAt: "2026-03-04T00:00:00Z",
        stage: "design",
      });
    },
  );
});

describe("GET /api/premium/children", () => {
  async function children(userId: string) {
    state.userId = userId;
    const res = await app.request("/api/premium/children");
    expect(res.status).toBe(200);
    return premiumChildrenSchema.parse(await res.json()).children;
  }

  test("계약 학부모에게는 계약하고 연결이 승인된 자녀만 준다", async () => {
    expect(await children("parent-1")).toEqual([
      { id: STUDENT_1, name: "김하나" },
    ]);
  });

  test("계약 자녀가 둘이면 이름 순서로 둘 다 준다", async () => {
    Object.assign(db.tables.premium_designations?.[1] ?? {}, {
      contract_parent_id: "parent-1",
    });
    db.tables.parent_child_links?.push({
      parent_id: "parent-1",
      student_id: STUDENT_2,
      status: "approved",
    });

    expect((await children("parent-1")).map((c) => c.name)).toEqual([
      "김하나",
      "이두리",
    ]);
  });

  test("학생에게는 빈 목록이다", async () => {
    expect(await children(STUDENT_1)).toEqual([]);
  });

  test("계약 학부모가 아니면 403 이다", async () => {
    state.userId = "parent-3";

    expect((await app.request("/api/premium/children")).status).toBe(403);
  });
});
