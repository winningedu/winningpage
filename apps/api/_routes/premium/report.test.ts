// GET /api/premium/report: MY서비스의 "보기"가 여는 리포트 하나.

import { premiumReportViewSchema } from "@winning/shared/premium/reportView.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";
import { buildReport } from "#api/_lib/selfeval/report/build.js";
import { sampleInput } from "#api/_lib/selfeval/report/sample.testkit.js";

const state = vi.hoisted(() => ({
  userId: "",
  db: null as unknown,
  tables: [] as string[],
  selects: [] as { table: string; columns: string }[],
}));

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

// 리포트 id 는 DB 처럼 uuid 다.
const G1 = "00000000-0000-4000-8000-000000000010";
const G2 = "00000000-0000-4000-8000-000000000011";
const G3 = "00000000-0000-4000-8000-000000000012";
const P1 = "00000000-0000-4000-8000-000000000013";
const P2 = "00000000-0000-4000-8000-000000000014";
const E1 = "00000000-0000-4000-8000-000000000015";
const E2 = "00000000-0000-4000-8000-000000000016";
const I1 = "00000000-0000-4000-8000-000000000017";
const MISSING = "00000000-0000-4000-8000-000000000099";

const profile = (id: string, member_type: string, name: string) => ({
  id,
  member_type,
  name,
  tenant_id: member_type === "student" ? "premium-1" : null,
});
const designation = (studentId: string, parentId: string) => ({
  student_id: studentId,
  contract_parent_id: parentId,
  tenant_id: "premium-1",
  start_date: "2026-01-02",
  end_date: "2026-05-31",
  time_zone: "Asia/Seoul", // tz-literal-ok: 지정 기록의 시간대 값
  released_at: null,
});

// 1-12 는 학부모에게서 빠지는 성적 민감 섹션이다.
const OPEN_SECTION = {
  id: "2-01",
  title: "탐구 주제",
  format: "text",
  body: "생명과학 탐구",
};
const GRADE_SECTION = {
  id: "1-12",
  title: "성적 곡선",
  format: "text",
  body: "내신 2.4 등급",
};

const growthRow = (id: string, studentId: string, status = "completed") => ({
  id,
  profile_id: studentId,
  status,
  current_step: 8,
  track: "고2",
  narrative_theme: "생명과학 탐구",
  grade_subthemes: null,
  stage: "탐색",
  axis_scores: null,
  consistency: null,
  sections: [OPEN_SECTION, GRADE_SECTION],
  signals: null,
  issued_at: status === "completed" ? "2026-03-02T00:00:00Z" : null,
  activity_ids: [],
  step_state: {},
  last_activity_at: "2026-03-02T00:00:00Z",
  created_at: "2026-03-01T00:00:00Z",
});

const session = (id: string, status: string, studentId = STUDENT_1) => ({
  id,
  profile_id: studentId,
  status,
  created_at: "2026-03-01T00:00:00Z",
  updated_at: "2026-03-02T00:00:00Z",
  completed_at: status === "completed" ? "2026-03-02T00:00:00Z" : null,
});

const selfevalPayload = JSON.parse(
  JSON.stringify(buildReport(sampleInput(), null).payload),
);

const DESIGN_SECTIONS = [{ id: "topic", label: "주제", text: "광합성" }];

let db: FakeDb;
let consented: boolean;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-04-01T00:00:00Z") });
  consented = true;
  db = createFakeDb({
    tables: {
      profiles: [
        profile(STUDENT_1, "student", "김하나"),
        profile(STUDENT_2, "student", "이두리"),
        profile("parent-1", "parent", "김부모"),
        profile("parent-2", "parent", "이부모"),
        profile("parent-3", "parent", "박부모"),
      ],
      premium_designations: [
        designation(STUDENT_1, "parent-1"),
        designation(STUDENT_2, "parent-2"),
      ],
      parent_child_links: [
        ["parent-1", STUDENT_1],
        // 아래 둘은 승인됐지만 이 학생의 계약 학부모가 아니다. parent-2 는 다른 학생을 계약했다.
        ["parent-2", STUDENT_1],
        ["parent-2", STUDENT_2],
        ["parent-3", STUDENT_1],
      ].map(([parent_id, student_id]) => ({
        parent_id,
        student_id,
        status: "approved",
      })),
      growth_reports: [
        growthRow(G1, STUDENT_1),
        growthRow(G2, STUDENT_2),
        growthRow(G3, STUDENT_1, "in_progress"),
      ],
      student_profiles: [{ profile_id: STUDENT_1, grade: "고2" }],
      performance_sessions: [
        {
          ...session(P1, "completed"),
          grade_label: "고1",
          selected_topic_id: "pt1",
        },
        session(P2, "in_progress"),
      ],
      performance_topics: [
        { id: "pt1", session_id: P1, title: "광합성 속도 탐구" },
        { id: "pt2", session_id: P2, title: "다른 세션의 주제" },
      ],
      performance_reports: [
        {
          session_id: P1,
          report_type: "design",
          created_at: "2026-03-01T00:00:00Z",
          updated_at: "2026-03-01T09:00:00Z",
          sections: { sections: DESIGN_SECTIONS },
        },
      ],
      selfeval_sessions: [
        session(E1, "completed"),
        {
          ...session(E2, "completed"),
          subject: "생명과학",
          activity_name: null,
          area: "subject",
        },
      ],
      selfeval_report_views: [
        {
          session_id: E2,
          status: "ready",
          built_at: "2026-03-02T00:00:00Z",
          payload: selfevalPayload,
        },
      ],
    },
    rpcs: {
      fn_premium_in_period: () => true,
      fn_premium_parent_can_view: () => consented,
      fn_local_date: () => "2026-06-01",
    },
  });
  const fake = createFakeSupabase(db);
  state.tables = [];
  state.selects = [];
  state.db = {
    ...fake,
    from: (table: string) => {
      state.tables.push(table);
      const query = fake.from(table);
      const select = query.select.bind(query);
      query.select = (columns = "*") => {
        state.selects.push({ table, columns });
        return select(columns);
      };
      return query;
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
});

function seedInquiry() {
  Object.assign(db.tables, {
    inquiry_sessions: [
      {
        ...session(I1, "completed"),
        grade_label: "고2",
        selected_topic_id: "t1",
        design_report_id: "d1",
        latest_evaluation_id: null,
        plan_item_id: null,
      },
    ],
    inquiry_topics: [
      {
        id: "t1",
        profile_id: STUDENT_1,
        link_kind: "followup",
        linkage_type: "direct",
        fit: "off",
        detail: {
          title: "탐구 제목",
          subtitle: "부제",
          question: "질문",
          hypothesis1: "가설1",
          hypothesis2: "가설2",
          verifiability: "",
          concepts: [],
          methodSteps: [],
          sourceCandidates: [],
          reason: "",
          careerLink: "",
          nextDirection: "",
          path: { from: "배양 실험", via: "후속", to: "질문" },
          fitReason: null,
          followUpQuestions: [],
        },
      },
    ],
    inquiry_assets: [],
    inquiry_reports: [
      {
        id: "d1",
        profile_id: STUDENT_1,
        report_type: "design",
        topic_id: "t1",
        submission_id: null,
        created_at: "2026-03-01T00:00:00Z",
        sections: {
          verifiability: "검증 가능",
          sections: [],
          sourceTable: [],
          searchPlan: [],
          interpretQuestions: {
            same: "a",
            different: "b",
            insufficient: "c",
          },
          scope: { minimum: [], optional: [] },
        },
      },
    ],
  });
}

async function get(userId: string, query: Record<string, string>) {
  state.userId = userId;
  const res = await app.request(
    `/api/premium/report?${new URLSearchParams(query)}`,
  );
  return { status: res.status, headers: res.headers, body: await res.json() };
}

const opened = async (userId: string, query: Record<string, string>) => {
  const r = await get(userId, query);
  expect(r.status).toBe(200);
  return premiumReportViewSchema.parse(r.body);
};

const asParent = (service: string, id: string) => ({
  service,
  id,
  studentId: STUDENT_1,
});

// 목록 판정은 읽지 않고 리포트 본문을 조립할 때만 읽는 표.
const BODY_TABLES = ["selfeval_report_views", "activity_records"];
// 목록 판정도 설계 저장 시각을 읽는 표. 본문 열은 리포트를 조립할 때만 읽는다.
const REPORT_TABLES = ["performance_reports", "inquiry_reports"];

const bodyReads = () => [
  ...state.tables.filter((t) => BODY_TABLES.includes(t)),
  ...state.selects.filter(
    ({ table, columns }) =>
      REPORT_TABLES.includes(table) &&
      (columns === "*" || columns.includes("sections")),
  ),
];

describe("GET /api/premium/report 학생", () => {
  test("자기 성장설계 리포트를 전체 섹션과 표지 값으로 받는다", async () => {
    const r = await get(STUDENT_1, { service: "growth", id: G1 });

    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(premiumReportViewSchema.parse(r.body)).toMatchObject({
      service: "growth",
      title: "성장설계 리포트",
      studentName: "김하나",
      gradeLabel: "고2",
      issuedAt: "2026-03-02T00:00:00Z",
      report: {
        sections: [OPEN_SECTION, GRADE_SECTION],
        excludedSectionIds: [],
      },
    });
  });

  test("수행평가와 자기평가 리포트를 콘솔과 같은 모양으로 받는다", async () => {
    expect(await opened(STUDENT_1, { service: "performance", id: P1 })).toEqual(
      {
        service: "performance",
        title: "수행평가 리포트",
        studentName: "김하나",
        gradeLabel: "고1",
        topicTitle: "광합성 속도 탐구",
        designSavedAt: "2026-03-01T09:00:00Z",
        finalSavedAt: null,
        design: { sections: DESIGN_SECTIONS },
        final: null,
      },
    );
    expect(await opened(STUDENT_1, { service: "selfeval", id: E2 })).toEqual({
      service: "selfeval",
      title: "자기평가 리포트",
      studentName: "김하나",
      subject: "생명과학",
      activityName: null,
      area: "subject",
      report: selfevalPayload,
    });
  });

  test("심화탐구는 그 세션의 설계 리포트를 받는다", async () => {
    seedInquiry();

    expect(
      await opened(STUDENT_1, { service: "inquiry", id: I1 }),
    ).toMatchObject({
      service: "inquiry",
      studentName: "김하나",
      gradeLabel: "고2",
      topicTitle: "탐구 제목",
      completedAt: "2026-03-02T00:00:00Z",
      design: { overview: { topicTitle: "탐구 제목" } },
      final: null,
    });
  });

  test("표지에 쓸 값이 없으면 null 이다", async () => {
    db.tables.student_profiles = [];
    db.tables.performance_topics = [];

    expect(
      await opened(STUDENT_1, { service: "growth", id: G1 }),
    ).toMatchObject({ gradeLabel: null });
    expect(
      await opened(STUDENT_1, { service: "performance", id: P1 }),
    ).toMatchObject({ topicTitle: null });
  });

  test.each([
    ["다른 학생의 리포트", "growth", G2],
    ["끝나지 않은 성장설계", "growth", G3],
    ["끝나지 않은 수행평가 세션", "performance", P2],
    ["서비스와 어긋난 id", "performance", G1],
    ["없는 id", "selfeval", MISSING],
  ])("%s 는 같은 404 이고 본문 표를 읽지 않는다", async (_, service, id) => {
    const r = await get(STUDENT_1, { service, id });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: "NOT_FOUND",
      detail: "자료를 찾을 수 없어요.",
    });
    expect(bodyReads()).toEqual([]);
  });

  test("다른 학생의 studentId 를 넣으면 404 다", async () => {
    const r = await get(STUDENT_1, {
      service: "growth",
      id: G2,
      studentId: STUDENT_2,
    });

    expect(r.status).toBe(404);
  });

  test("이용 기간이 끝난 회원은 403 이다", async () => {
    db.rpcs.fn_premium_in_period = () => false;

    const r = await get(STUDENT_1, { service: "growth", id: G1 });

    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_ENDED");
  });

  test.each([{ id: "g1" }, { id: G1, studentId: "me" }])(
    "uuid 가 아닌 %o 는 400 이고 아무 리포트도 읽지 않는다",
    async (query) => {
      const r = await get(STUDENT_1, { service: "growth", ...query });

      expect(r.status).toBe(400);
      expect(r.body.code).toBe("VALIDATION_FAILED");
      expect(state.tables).not.toContain("growth_reports");
    },
  );

  test.each(["diagnosis", "goal", "x"])("%s 서비스는 400 이다", async (s) => {
    const r = await get(STUDENT_1, { service: s, id: G1 });

    expect(r.status).toBe(400);
  });
});

describe("GET /api/premium/report 아직 만들어지지 않은 자기평가 리포트", () => {
  test.each([
    ["학생", STUDENT_1, { service: "selfeval", id: E1 }],
    ["학부모", "parent-1", asParent("selfeval", E1)],
  ])(
    "%s에게 화면이 구분할 수 있는 code 로 404 를 주고 아무것도 만들지 않는다",
    async (_, userId, query) => {
      const before = structuredClone(db.tables);

      const r = await get(userId, query);

      expect(r.status).toBe(404);
      expect(r.body.code).toBe("PREMIUM_REPORT_NOT_BUILT");
      expect(db.tables).toEqual(before);
    },
  );
});

describe("GET /api/premium/report 수행평가의 결과 리포트", () => {
  const FINAL_SECTIONS = [{ id: "s1", label: "본론", text: "최종 제출 글" }];
  const EVALUATION_TEXT = "평가에만 있는 글";

  beforeEach(() => {
    db.tables.performance_reports = [
      ...(db.tables.performance_reports ?? []),
      {
        session_id: P1,
        report_type: "evaluation",
        created_at: "2026-03-02T00:00:00Z",
        updated_at: "2026-03-02T09:00:00Z",
        score: 87,
        summary: EVALUATION_TEXT,
        sections: {
          score: 87,
          summary: EVALUATION_TEXT,
          sections: [{ id: "e1", label: "평가표", text: EVALUATION_TEXT }],
        },
      },
      {
        session_id: P1,
        report_type: "final_submission",
        created_at: "2026-03-03T00:00:00Z",
        updated_at: "2026-03-03T09:00:00Z",
        score: null,
        summary: null,
        sections: { sections: FINAL_SECTIONS },
      },
    ];
  });

  test.each([
    ["학생", STUDENT_1, { service: "performance", id: P1 }],
    ["학부모", "parent-1", asParent("performance", P1)],
  ])(
    "%s은 설계와 최종 제출본을 받고 평가 값은 응답에 없다",
    async (_, userId, query) => {
      const r = await get(userId, query);

      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        design: { sections: DESIGN_SECTIONS },
        final: { sections: FINAL_SECTIONS },
        finalSavedAt: "2026-03-03T09:00:00Z",
      });
      expect(Object.keys(r.body).sort()).toEqual([
        "design",
        "designSavedAt",
        "final",
        "finalSavedAt",
        "gradeLabel",
        "service",
        "studentName",
        "title",
        "topicTitle",
      ]);
      const text = JSON.stringify(r.body);
      expect(text).not.toContain(EVALUATION_TEXT);
      expect(text).not.toContain("87");
      expect(text).not.toContain("2026-03-02T09:00:00Z");
    },
  );
});

describe("GET /api/premium/report 심화탐구의 결과 리포트", () => {
  const EVALUATION_TEXT = "평가에만 있는 글";
  const FIELDS = {
    topic: "탐구 제목",
    concept: "삼투",
    method: "농도를 바꿔 쟀다",
    result: "속도가 늘었다",
    limitation: "표본이 적다",
    numbers: ["3회 쟀다"],
    sources: ["교과서"],
  };
  const SUBMITTED = {
    I: "동기 글",
    II: "가설 글",
    III: "방법 글",
    IV: "결과 글",
    V: "",
    VI: "한계 글",
    VII: "",
    VIII: "교과서",
  };

  beforeEach(() => {
    seedInquiry();
    const inquiryReport = (id: string, report_type: string) => ({
      id,
      profile_id: STUDENT_1,
      report_type,
      topic_id: "t1",
      submission_id: null,
      created_at: "2026-03-02T00:00:00Z",
    });
    Object.assign(db.tables.inquiry_sessions?.[0] as object, {
      latest_evaluation_id: "ev1",
      final_report_id: "f1",
    });
    db.tables.inquiry_reports = [
      ...(db.tables.inquiry_reports ?? []),
      {
        ...inquiryReport("ev1", "evaluation"),
        submission_id: "sub1",
        score: 87.5,
        label: "ready_with_minor_edits",
        sections: {
          total: 87.5,
          label: "ready_with_minor_edits",
          items: [{ comment: EVALUATION_TEXT }],
          coreErrors: [{ detail: EVALUATION_TEXT }],
        },
      },
      {
        ...inquiryReport("f1", "final"),
        sections: { ...FIELDS, score: 87.5 },
      },
    ];
    db.tables.inquiry_submissions = [
      {
        id: "sub1",
        session_id: I1,
        profile_id: STUDENT_1,
        revision: 1,
        sections: SUBMITTED,
        char_counts: {},
        is_draft: false,
        updated_at: "2026-03-02T00:00:00Z",
      },
    ];
  });

  test.each([
    ["학생", STUDENT_1, { service: "inquiry", id: I1 }],
    ["학부모", "parent-1", asParent("inquiry", I1)],
  ])(
    "%s은 설계, 확정 저장 내용, 최종 본문을 받고 평가 값은 응답에 없다",
    async (_, userId, query) => {
      const r = await get(userId, query);

      expect(r.status).toBe(200);
      expect(r.body.final).toEqual({ fields: FIELDS, sections: SUBMITTED });
      expect(r.body.design.overview.topicTitle).toBe("탐구 제목");
      expect(Object.keys(r.body).sort()).toEqual([
        "completedAt",
        "design",
        "final",
        "gradeLabel",
        "service",
        "studentName",
        "title",
        "topicTitle",
      ]);
      const text = JSON.stringify(r.body);
      expect(text).not.toContain(EVALUATION_TEXT);
      expect(text).not.toContain("87.5");
      expect(text).not.toContain("ready_with_minor_edits");
    },
  );
});

describe("GET /api/premium/report 학부모", () => {
  test("동의한 계약 학부모의 성장설계에는 성적 민감 섹션이 없다", async () => {
    const view = await opened("parent-1", asParent("growth", G1));

    expect(view).toMatchObject({
      studentName: "김하나",
      report: {
        sections: [OPEN_SECTION],
        excludedSectionIds: ["1-12"],
      },
    });
    expect(JSON.stringify(view)).not.toContain(GRADE_SECTION.body);
  });

  test("이 학생을 계약하지 않은 학부모는 404 다", async () => {
    const r = await get("parent-2", asParent("growth", G1));

    expect(r.status).toBe(404);
    expect(state.tables).not.toContain("growth_reports");
  });

  test("계약이 하나도 없는 학부모는 프리미엄의 문에서 403 이다", async () => {
    const r = await get("parent-3", asParent("growth", G1));

    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_NOT_MEMBER");
    expect(state.tables).not.toContain("growth_reports");
  });

  test("지금 열람 동의가 없으면 자료함과 같은 403 이다", async () => {
    consented = false;

    const r = await get("parent-1", asParent("performance", P1));

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "FORBIDDEN",
      detail: "자녀의 자료를 볼 수 있는 동의가 없어요.",
    });
    expect(state.tables).not.toContain("performance_sessions");
  });

  test("볼 수 없는 기간의 리포트는 404 이고 본문 표를 읽지 않는다", async () => {
    // 지금은 열람할 수 있지만 리포트가 걸친 3월은 닫혀 있다.
    db.rpcs.fn_premium_parent_can_view = (args) =>
      String(args.p_from) >= "2026-04-01";

    const r = await get("parent-1", asParent("performance", P1));

    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NOT_FOUND");
    expect(bodyReads()).toEqual([]);
  });
});

// 자기평가 본문은 세션 기간 밖의 활동 기록까지 모아 만든다.
describe("자기평가 리포트의 학부모 열람 구간", () => {
  // 앞선 지정에는 동의가 없고 지금 지정(2026-01-02 부터)에는 있다.
  const onlyCurrentDesignation = (args: Record<string, unknown>) =>
    String(args.p_from) >= "2026-01-02";

  const listed = async (userId: string, query = "") => {
    state.userId = userId;
    const res = await app.request(`/api/premium/my-services${query}`);
    const body = (await res.json()) as {
      reports: { service: string; id: string }[];
    };
    return body.reports.map((r) => `${r.service}:${r.id}`).sort();
  };

  test("앞선 지정에 동의가 없으면 목록에 없고 열면 404 다. 지금 기간의 다른 리포트는 그대로다", async () => {
    db.rpcs.fn_premium_parent_can_view = onlyCurrentDesignation;

    const r = await get("parent-1", asParent("selfeval", E2));

    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NOT_FOUND");
    expect(state.tables).not.toContain("selfeval_report_views");
    expect(await listed("parent-1", `?studentId=${STUDENT_1}`)).toEqual([
      `growth:${G1}`,
      `performance:${P1}`,
    ]);
    expect((await get("parent-1", asParent("performance", P1))).status).toBe(
      200,
    );
  });

  test("모든 지정에 동의가 있으면 목록에 있고 열린다", async () => {
    expect((await get("parent-1", asParent("selfeval", E2))).status).toBe(200);
    expect(await listed("parent-1", `?studentId=${STUDENT_1}`)).toContain(
      `selfeval:${E2}`,
    );
  });

  test("학생 본인은 영향이 없다", async () => {
    db.rpcs.fn_premium_parent_can_view = onlyCurrentDesignation;

    expect((await get(STUDENT_1, { service: "selfeval", id: E2 })).status).toBe(
      200,
    );
    expect(await listed(STUDENT_1)).toContain(`selfeval:${E2}`);
  });
});

describe("GET /api/premium/report 설계 리포트만 있는 세션", () => {
  const PD = "00000000-0000-4000-8000-000000000020";
  const ID = "00000000-0000-4000-8000-000000000021";
  const PX = "00000000-0000-4000-8000-000000000022";
  const PN = "00000000-0000-4000-8000-000000000023";
  const PO = "00000000-0000-4000-8000-000000000024";
  const DRAFT_TEXT = "작성 중인 본문";
  const EVALUATION_TEXT = "평가에만 있는 글";

  // 세션은 3월 1일에 만들었고 설계는 3월 2일에 저장했다.
  const performanceDesign = (sessionId: string) => ({
    session_id: sessionId,
    report_type: "design",
    created_at: "2026-03-02T00:00:00Z",
    updated_at: "2026-03-02T00:00:00Z",
    sections: { sections: DESIGN_SECTIONS },
  });

  beforeEach(() => {
    seedInquiry();
    Object.assign(db.tables.inquiry_sessions?.[0] as object, {
      id: ID,
      status: "archived",
      completed_at: null,
      latest_evaluation_id: "ev1",
      final_report_id: null,
    });
    Object.assign(db.tables.inquiry_reports?.[0] as object, {
      created_at: "2026-03-02T00:00:00Z",
    });
    db.tables.inquiry_reports?.push({
      id: "ev1",
      profile_id: STUDENT_1,
      report_type: "evaluation",
      score: 87.5,
      sections: { items: [{ comment: EVALUATION_TEXT }] },
      created_at: "2026-03-03T00:00:00Z",
    });
    db.tables.inquiry_submissions = [
      {
        id: "sub1",
        session_id: ID,
        profile_id: STUDENT_1,
        revision: 1,
        sections: { I: DRAFT_TEXT },
        char_counts: {},
        is_draft: true,
        updated_at: "2026-03-03T00:00:00Z",
      },
    ];
    db.tables.performance_sessions?.push(
      { ...session(PD, "in_progress"), grade_label: "고1" },
      session(PX, "archived"),
      session(PN, "in_progress"),
      session(PO, "in_progress", STUDENT_2),
    );
    db.tables.performance_reports?.push(
      performanceDesign(PD),
      performanceDesign(PX),
      performanceDesign(PO),
      {
        session_id: PD,
        report_type: "evaluation",
        created_at: "2026-03-03T00:00:00Z",
        updated_at: "2026-03-03T00:00:00Z",
        sections: { score: 87.5, summary: EVALUATION_TEXT },
      },
    );
    db.tables.performance_submissions = [
      { session_id: PD, content: DRAFT_TEXT, is_draft: true },
    ];
  });

  test.each([
    ["학생", STUDENT_1, { service: "performance", id: PD }],
    ["학부모", "parent-1", asParent("performance", PD)],
    ["학생", STUDENT_1, { service: "inquiry", id: ID }],
    ["학부모", "parent-1", asParent("inquiry", ID)],
  ])(
    "%s은 설계만 받고 작성 중인 본문, 평가, 점수는 응답에 없다(%#)",
    async (_, userId, query) => {
      const r = await get(userId, query);

      expect(r.status).toBe(200);
      expect(r.body.design).not.toBeNull();
      expect(r.body.final).toBeNull();
      expect(r.body).not.toHaveProperty("evaluation");
      const text = JSON.stringify(r.body);
      expect(text).not.toContain(DRAFT_TEXT);
      expect(text).not.toContain(EVALUATION_TEXT);
      expect(text).not.toContain("87.5");
      expect(text).not.toContain("2026-03-03");
    },
  );

  test.each([
    ["다른 학생의 세션", PO],
    ["치운 수행평가 세션", PX],
    ["설계가 없는 진행 중 세션", PN],
  ])("%s 은 학생과 학부모 모두에게 404 다", async (_, id) => {
    expect((await get(STUDENT_1, { service: "performance", id })).status).toBe(
      404,
    );
    expect((await get("parent-1", asParent("performance", id))).status).toBe(
      404,
    );
    expect(bodyReads()).toEqual([]);
  });

  test.each([
    ["performance", PD],
    ["inquiry", ID],
  ])(
    "%s 설계를 동의 없는 기간에 만들었으면 학부모 목록에 없고 열면 404 다",
    async (service, id) => {
      // 세션을 만든 3월 1일은 닫혀 있고 설계를 저장한 3월 2일은 열려 있다.
      db.rpcs.fn_premium_parent_can_view = (args) =>
        String(args.p_from) >= "2026-03-02";

      expect((await get("parent-1", asParent(service, id))).status).toBe(404);
      state.userId = "parent-1";
      const list = await app.request(
        `/api/premium/my-services?studentId=${STUDENT_1}`,
      );
      expect(JSON.stringify(await list.json())).not.toContain(id);
      expect(bodyReads()).toEqual([]);
    },
  );

  test("학부모의 열람 구간은 세션 생성부터 설계 저장까지다", async () => {
    // 지금(4월 1일)의 동의와, 설계가 걸친 구간만 연다.
    db.rpcs.fn_premium_parent_can_view = (args) =>
      String(args.p_from) >= "2026-04-01" ||
      (String(args.p_from) >= "2026-03-01" &&
        String(args.p_to) <= "2026-03-02T00:00:00Z");

    expect((await get("parent-1", asParent("performance", PD))).status).toBe(
      200,
    );
  });
});
