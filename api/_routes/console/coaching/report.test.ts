// GET /api/console/coaching/report 계약 검증(W9b 리포트 보기 전용). 글만 돌려주고 열람마다 report_view 를 남긴다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { coachingReportResponseSchema } from "../../../../shared/console/coaching/report.js";
import { scoreDiagnosisV3 } from "../../../../src/lib/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "../../../../src/lib/diagnosis-v3/testFixtures.js";
import { SCHEMA_VERSION } from "../../../../src/lib/diagnosis-v3/version.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";
import { buildReport } from "../../../_lib/selfeval/report/build.js";
import { sampleInput } from "../../../_lib/selfeval/report/sample.testkit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../app.js";

const route = { app, path: "/api/console/coaching/report" };
const get = (query: Record<string, string>) =>
  callRoute(route, { method: "GET", query });

/** maybeSingle() 로 id 한 건을 읽는 조회에는 행 하나를, 그 밖에는 목록을 돌려준다. */
const oneOrAll = <R extends Record<string, unknown>>(
  rows: R[],
  f: Record<string, unknown>,
) =>
  typeof f.id === "string"
    ? (matchRows(rows, f)[0] ?? null)
    : matchRows(rows, f);

const storedV3 = () =>
  JSON.parse(
    JSON.stringify(scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT)),
  );

const enrollment = (over: Record<string, unknown>) => ({
  tenant_id: "tenant-1",
  school_year: 2026,
  status: "active",
  grade: "고2",
  class_id: "c-A",
  number: 1,
  ...over,
});

// 학습진단 payload: 1쪽 6영역(학습 실행 역량)과 2쪽 6영역(준비도). 이름은 AREA_LABEL 이다.
const DIAGNOSIS_PAYLOAD = {
  learningAxes: [
    { name: "목표 설정", score: 62 },
    { name: "계획 설계", score: 60 },
    { name: "실행 지속", score: 62 },
    { name: "시간 관리", score: 62 },
    { name: "학습 피드백", score: 64 },
    { name: "학습 안정", score: 62 },
  ],
  readiness: {
    areas: [
      { name: "교과 관리", score: 74 },
      { name: "수행 대응", score: 80 },
      { name: "탐구 심화", score: 80 },
      { name: "활동 연계", score: 76 },
      { name: "기록 정리", score: 80 },
      { name: "입시 전략", score: 78 },
    ],
  },
};

// 오늘 2026-11-02(월). 이번 주 = 어제까지 7일(10-26 ~ 11-01), 오늘 기록은 계산에 넣지 않는다.
const RECORDS = [
  ["2026-11-02", 5, 3, 0], // 오늘, 이번 주 밖
  ["2026-10-26", 5, 3, 5],
  ["2026-10-31", 5, 3, 2],
  ["2026-10-30", 5, 3, 4],
  ["2026-10-29", 5, 3, 2],
  ["2026-10-28", 5, 3, 5.5],
  ["2026-10-27", 5, 3, 3],
  ["2026-10-20", 5, 3, 3], // 지난주 밖
].map(([record_date, ideal, min, hours], id) => ({
  id,
  profile_id: "s1",
  record_date,
  record_index: 1,
  target_ideal_hours: ideal,
  target_min_hours: min,
  study_hours: hours,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-02T03:00:00+09:00"));
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        enrollment({ student_id: "s1", number: 1 }),
        enrollment({ student_id: "s2", class_id: "c-B", number: 2 }),
        enrollment({ student_id: "s3", number: 3 }),
        enrollment({
          student_id: "s9",
          tenant_id: "tenant-2",
          class_id: "c-X",
        }),
        enrollment({ student_id: "s5", status: "graduated" }),
      ],
      f,
    );
  kit.state.rows.classes = (f) =>
    matchRows(
      [
        {
          id: "c-A",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "3",
        },
        {
          id: "c-B",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "4",
        },
      ],
      f,
    );
  kit.state.rows.class_groups = () => [];
  kit.state.rows.student_extra_classes = () => [];
  kit.state.rows.profiles = (f) =>
    matchRows(
      [
        { id: "s1", name: "김서연" },
        { id: "s2", name: "윤하린" },
        { id: "s3", name: "이서준" },
      ],
      f,
    );
  kit.state.rows.teacher_class_assignments = (f) =>
    matchRows(
      [{ class_id: "c-A", teacher_id: "t1", tenant_id: "tenant-1" }],
      f,
    );
  kit.state.rows.teachers = (f) =>
    matchRows([{ id: "t1", name: "박지훈", tenant_id: "tenant-1" }], f);
  // s1 은 학습진단, 목표관리, 수행평가, 심화탐구를 쓴다. s3 은 아무것도 쓰지 않는다.
  kit.state.rows.diagnosis_attempts = (f) =>
    matchRows([{ id: "d1", profile_id: "s1" }], f);
  kit.state.rows.diagnosis_reports = (f) =>
    matchRows(
      [
        {
          attempt_id: "d1",
          profile_id: "s1",
          diagnosed_at: "2026-03-10T00:00:00Z",
          payload: DIAGNOSIS_PAYLOAD,
          snapshot: { gradeTrend: "UP_MOST" },
        },
      ],
      f,
    );
  kit.state.rows.goal_students = (f) =>
    matchRows(
      [
        {
          profile_id: "s1",
          ideal_university: "가나대",
          ideal_department: "경영학과",
          min_university: "다라대",
          min_department: "경영학과",
        },
      ],
      f,
    );
  kit.state.rows.goal_daily_records = (f) => matchRows(RECORDS, f);
  kit.state.rows.growth_profiles = () => [];
  kit.state.rows.growth_reports = () => [];
  kit.state.rows.performance_sessions = (f) =>
    matchRows(
      [
        { id: "p1", profile_id: "s1" },
        { id: "p2", profile_id: "s1" },
      ],
      f,
    );
  kit.state.rows.performance_reports = (f) =>
    matchRows(
      [{ id: "pr1", session_id: "p1", report_type: "evaluation", score: 73 }],
      f,
    );
  kit.state.rows.selfeval_sessions = () => [];
  kit.state.rows.selfeval_reports = () => [];
  kit.state.rows.inquiry_sessions = (f) =>
    matchRows(
      [
        {
          id: "i1",
          profile_id: "s1",
          selected_topic_id: "it1",
          latest_evaluation_id: null,
          created_at: "2026-10-01",
        },
      ],
      f,
    );
  kit.state.rows.inquiry_topics = (f) =>
    matchRows([{ id: "it1", fit: "보통" }], f);
  kit.state.rows.inquiry_reports = () => [];
});

afterEach(() => {
  vi.useRealTimers();
});

const audits = () =>
  kit.state.inserts.filter((i) => i.table === "admin_access_logs");

describe("GET /api/console/coaching/report", () => {
  test("a bad service or a missing student is 400", async () => {
    const badService = await get({ studentId: "s1", service: "x" });
    expect(badService.status).toBe(400);
    expect(badService.body).toMatchObject({ code: "VALIDATION_FAILED" });
    const noStudent = await get({ service: "diagnosis" });
    expect(noStudent.status).toBe(400);
    expect(noStudent.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("a student out of scope is 404 and leaves no record", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
      teacher_id: "t",
    });
    const r = await get({ studentId: "s2", service: "diagnosis" });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(audits()).toEqual([]);
  });

  test("a homeroom of an extra class of the student opens the report, a teacher with neither class is 404 and leaves no record", async () => {
    kit.state.rows.diagnosis_reports = (f) =>
      matchRows(
        [
          {
            attempt_id: "d1",
            profile_id: "s1",
            created_at: "2026-03-10",
            diagnosed_at: "2026-03-10T00:00:00Z",
            schema_version: SCHEMA_VERSION,
            payload: storedV3(),
            snapshot: {},
          },
        ],
        f,
      );
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            student_id: "s1",
            school_year: 2026,
            class_id: "c-Q",
          },
        ],
        f,
      );
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Q"],
      teacher_id: "t",
    });
    const ok = await get({ studentId: "s1", service: "diagnosis" });
    expect(ok.status).toBe(200);
    expect(audits()).toHaveLength(1);

    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "t",
    });
    const denied = await get({ studentId: "s1", service: "diagnosis" });
    expect(denied.status).toBe(404);
    expect(audits()).toHaveLength(1);
  });

  test("diagnosis: the stored v3 row the student view draws, and one report_view record", async () => {
    const payload = storedV3();
    kit.state.rows.diagnosis_reports = (f) =>
      matchRows(
        [
          {
            attempt_id: "d1",
            profile_id: "s1",
            created_at: "2026-03-10",
            diagnosed_at: "2026-03-10T00:00:00Z",
            schema_version: SCHEMA_VERSION,
            payload,
            snapshot: { answers: { q1: "비공개" } },
          },
        ],
        f,
      );
    const r = await get({ studentId: "s1", service: "diagnosis" });
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(coachingReportResponseSchema.parse(r.body)).toEqual({
      service: "diagnosis",
      title: "학습진단 리포트",
      report: {
        schema_version: SCHEMA_VERSION,
        diagnosed_at: "2026-03-10T00:00:00Z",
        payload,
        snapshot: null,
      },
    });
    expect(audits()).toHaveLength(1);
    expect(audits()[0]?.row).toMatchObject({
      action: "report_view",
      resource_key: "coachingReport",
      target_id: "s1",
      meta: { service: "diagnosis" },
    });
  });

  test("diagnosis: a v3 payload that fails the document schema is 404 and logs only the issue paths", async () => {
    const payload = storedV3();
    payload.pages.p1.title = 42;
    kit.state.rows.diagnosis_reports = (f) =>
      matchRows(
        [
          {
            attempt_id: "d1",
            profile_id: "s1",
            created_at: "2026-03-10",
            diagnosed_at: "2026-03-10T00:00:00Z",
            schema_version: SCHEMA_VERSION,
            payload,
            snapshot: {},
          },
        ],
        f,
      );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await get({ studentId: "s1", service: "diagnosis" });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NO_REPORT" });
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain("pages.p1.title");
    expect(logged).not.toContain("42");
    expect(audits()).toEqual([]);
  });

  test("diagnosis: an older row keeps its payload and only the grade answer of the snapshot", async () => {
    const payload = { student: { name: null }, headlineLines: ["요약"] };
    kit.state.rows.diagnosis_reports = (f) =>
      matchRows(
        [
          {
            attempt_id: "d1",
            profile_id: "s1",
            created_at: "2026-03-10",
            diagnosed_at: "2026-03-10T00:00:00Z",
            schema_version: "2026-08-v2",
            payload,
            snapshot: {
              profile: { gradeLevel: "g2", phone: "010" },
              answers: { q9: "비공개" },
            },
          },
        ],
        f,
      );
    const r = await get({ studentId: "s1", service: "diagnosis" });
    expect(coachingReportResponseSchema.parse(r.body)).toEqual({
      service: "diagnosis",
      title: "학습진단 리포트",
      report: {
        schema_version: "2026-08-v2",
        diagnosed_at: "2026-03-10T00:00:00Z",
        payload,
        snapshot: { profile: { gradeLevel: "g2" } },
      },
    });
  });

  test("performance: the design and evaluation reports of the session with the newest report, as the student view reads them", async () => {
    const designSections = [
      {
        id: "topic",
        label: "주제",
        blocks: [
          { type: "keyValue", rows: [{ label: "주제명", value: "광합성" }] },
        ],
      },
    ];
    const evaluationSections = [
      { id: "fix", label: "보완할 점", text: "근거를 더 쓰세요" },
    ];
    kit.state.rows.performance_reports = (f) =>
      matchRows(
        [
          {
            id: "old",
            session_id: "p2",
            report_type: "evaluation",
            created_at: "2026-09-01",
            score: 50,
            summary: "예전 세션",
            sections: { sections: [{ label: "x", text: "예전" }] },
          },
          {
            id: "d1",
            session_id: "p1",
            report_type: "design",
            created_at: "2026-10-01",
            score: null,
            summary: null,
            sections: {
              structure: { secret: "구조" },
              resources: [{ title: "자료" }],
              sections: designSections,
            },
          },
          {
            id: "e1",
            session_id: "p1",
            report_type: "evaluation",
            created_at: "2026-10-20",
            score: 80,
            summary: "수행평가 종합 의견",
            sections: {
              structure: { secret: "구조" },
              sections: evaluationSections,
            },
          },
          {
            id: "f1",
            session_id: "p1",
            report_type: "final_submission",
            created_at: "2026-10-21",
            sections: { sections: [{ label: "최종", text: "제출본" }] },
          },
        ],
        f,
      );
    const r = await get({ studentId: "s1", service: "performance" });
    expect(coachingReportResponseSchema.parse(r.body)).toEqual({
      service: "performance",
      title: "수행평가 리포트",
      design: { sections: designSections },
      evaluation: {
        score: 80,
        summary: "수행평가 종합 의견",
        sections: evaluationSections,
      },
    });
  });

  test("growth: the newest completed report in the full student view, without the plan items", async () => {
    const sections = [
      { id: "2-01", title: "탐구 주제", format: "text", body: "생명과학 탐구" },
    ];
    const report = {
      id: "g1",
      profile_id: "s1",
      status: "completed",
      current_step: 8,
      track: "고2",
      narrative_theme: "생명과학 탐구",
      grade_subthemes: null,
      stage: "탐색",
      axis_scores: null,
      consistency: null,
      sections,
      signals: null,
      issued_at: "2026-10-01T00:00:00Z",
      activity_ids: ["a1"],
      step_state: {},
      last_activity_at: "2026-10-02T00:00:00Z",
      created_at: "2026-09-01T00:00:00Z",
    };
    kit.state.rows.growth_profiles = (f) =>
      matchRows([{ profile_id: "s1" }], f);
    kit.state.rows.growth_reports = (f) =>
      matchRows(
        [
          report,
          { ...report, id: "g0", status: "draft", created_at: "2026-11-01" },
        ],
        f,
      );
    kit.state.rows.activity_records = (f) =>
      matchRows(
        [{ id: "a1", profile_id: "s1", grade_label: "고1", semester: 1 }],
        f,
      );
    const r = await get({ studentId: "s1", service: "growth" });
    const body = coachingReportResponseSchema.parse(r.body);
    expect(body).toEqual({
      service: "growth",
      title: "성장설계 리포트",
      report: {
        narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
        overview: expect.any(Array),
        sections,
        omitted: expect.anything(),
        excludedSectionIds: [],
      },
    });
    expect(r.body).not.toHaveProperty("report.planItems");
  });

  test("selfeval: the newest ready report document of the student's sessions", async () => {
    const payload = JSON.parse(
      JSON.stringify(buildReport(sampleInput(), null).payload),
    );
    kit.state.rows.selfeval_sessions = (f) =>
      matchRows(
        [
          { id: "se1", profile_id: "s1" },
          { id: "se2", profile_id: "s1" },
        ],
        f,
      );
    kit.state.rows.selfeval_report_views = (f) =>
      matchRows(
        [
          {
            session_id: "se1",
            status: "ready",
            built_at: "2026-10-01T00:00:00Z",
            payload: {
              ...payload,
              cover: { ...payload.cover, subjectTitle: "예전" },
            },
            tag_map: { P1: "비공개" },
          },
          {
            session_id: "se2",
            status: "ready",
            built_at: "2026-10-20T00:00:00Z",
            payload,
            tag_map: { P1: "비공개" },
          },
          {
            session_id: "se1",
            status: "failed",
            built_at: "2026-10-30T00:00:00Z",
            payload: {},
            tag_map: {},
          },
        ],
        f,
      );
    const r = await get({ studentId: "s1", service: "selfeval" });
    expect(coachingReportResponseSchema.parse(r.body)).toEqual({
      service: "selfeval",
      title: "자기평가 리포트",
      report: payload,
    });
  });

  test("inquiry: the design and evaluation reports of the newest session that has one, as the student report page builds them", async () => {
    const session = {
      id: "i2",
      profile_id: "s1",
      status: "completed",
      grade_label: "고2",
      semester: 1,
      career: "의사",
      area: "subject",
      subject: "생명과학",
      activity_name: null,
      growth_report_id: null,
      plan_item_id: null,
      reply_pending: false,
      selected_topic_id: "t1",
      design_report_id: "d1",
      latest_evaluation_id: "e1",
      final_report_id: null,
      generation_state: {},
      topic_round_count: 1,
      evaluation_count: 1,
      last_activity_at: "2026-10-05T00:00:00Z",
      completed_at: "2026-10-05T00:00:00Z",
      created_at: "2026-10-01T00:00:00Z",
    };
    kit.state.rows.inquiry_sessions = (f) =>
      oneOrAll(
        [
          session,
          // 더 새 세션이지만 아직 리포트가 없다
          {
            ...session,
            id: "i3",
            design_report_id: null,
            latest_evaluation_id: null,
            created_at: "2026-11-01T00:00:00Z",
          },
        ],
        f,
      );
    kit.state.rows.inquiry_topics = (f) =>
      oneOrAll(
        [
          {
            id: "t1",
            profile_id: "s1",
            round: 1,
            idx: 1,
            link_kind: "followup",
            linkage_type: "direct",
            fit: "off",
            selected: true,
            detail: {
              title: "제목",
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
        f,
      );
    kit.state.rows.inquiry_assets = () => [];
    kit.state.rows.inquiry_reports = (f) =>
      oneOrAll(
        [
          {
            id: "d1",
            profile_id: "s1",
            report_type: "design",
            topic_id: "t1",
            submission_id: null,
            score: null,
            label: null,
            created_at: "2026-10-03T00:00:00Z",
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
          {
            id: "e1",
            profile_id: "s1",
            report_type: "evaluation",
            topic_id: "t1",
            submission_id: "sub1",
            score: 72,
            label: "ready_with_minor_edits",
            created_at: "2026-10-04T00:00:00Z",
            sections: {
              total: 71,
              label: "revision_needed",
              items: [],
              coreErrors: [],
              fixFirst: [],
              mustFix: [],
              checklist: [],
              sources: [],
              placeholders: {},
            },
          },
        ],
        f,
      );
    kit.state.rows.inquiry_submissions = (f) =>
      oneOrAll(
        [
          {
            id: "sub1",
            profile_id: "s1",
            revision: 3,
            sections: {},
            char_counts: {},
            is_draft: false,
            updated_at: "2026-10-04T00:00:00Z",
          },
        ],
        f,
      );
    const r = await get({ studentId: "s1", service: "inquiry" });
    expect(r.status).toBe(200);
    const body = coachingReportResponseSchema.parse(r.body);
    expect(body).toMatchObject({
      service: "inquiry",
      title: "심화탐구 리포트",
      design: {
        verifiability: "검증 가능",
        overview: {
          topicTitle: "제목",
          startActivity: "배양 실험",
          stageLabel: expect.any(String),
        },
        reliability: "C",
      },
      evaluation: {
        id: "e1",
        total: 72,
        label: "ready_with_minor_edits",
        revision: 3,
      },
    });
  });

  test("a service the student does not use has no report", async () => {
    const selfeval = await get({ studentId: "s1", service: "selfeval" });
    expect(selfeval.body).toMatchObject({
      code: "NO_REPORT",
      detail: "열람할 리포트가 없습니다.",
    });
    expect(audits()).toEqual([]);
  });

  test.each([
    ["diagnosis", "diagnosis_reports", 1, "created_at"],
    ["growth", "growth_reports", 1, "created_at"],
    // 가장 최근 리포트의 세션, 그 세션의 설계와 평가 리포트 한 행씩
    ["performance", "performance_reports", 3, "created_at"],
    ["selfeval", "selfeval_report_views", 1, "built_at"],
  ])(
    "%s: reads only the latest rows of the report table, newest first, instead of every payload",
    async (service, table, count, column) => {
      kit.state.rows.growth_profiles = (f) =>
        matchRows([{ profile_id: "s1" }], f);
      kit.state.rows.selfeval_sessions = (f) =>
        matchRows([{ id: "se1", profile_id: "s1" }], f);
      const sections = [{ title: "요약", body: ["내용"], format: "text" }];
      const row = {
        id: "r1",
        profile_id: "s1",
        session_id: "p1",
        attempt_id: "d1",
        report_type: "evaluation",
        status: "completed",
        created_at: "2026-10-20",
        payload: DIAGNOSIS_PAYLOAD,
        summary: "",
        sections,
      };
      kit.state.rows[table] = (f) => matchRows([row], f);

      await get({ studentId: "s1", service });

      // 서비스 사용 여부 판정이 읽는 행(growth_reports 의 profile_id)은 빼고 리포트 본문을 읽는 쪽만 본다.
      const reads = kit.state.reads.filter(
        (r) => r.table === table && r.limit !== undefined,
      );
      expect(reads).toHaveLength(count);
      for (const read of reads) {
        expect(read).toMatchObject({
          orderBy: { column, ascending: false },
          limit: 1,
        });
      }
    },
  );

  test("a failed audit write is a 500, so a report is never shown unrecorded", async () => {
    kit.state.insertErrors.admin_access_logs = { code: "XX000" };
    kit.state.rows.diagnosis_reports = (f) =>
      matchRows(
        [
          {
            attempt_id: "d1",
            profile_id: "s1",
            created_at: "2026-03-10",
            diagnosed_at: "2026-03-10T00:00:00Z",
            schema_version: SCHEMA_VERSION,
            payload: storedV3(),
            snapshot: {},
          },
        ],
        f,
      );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get({ studentId: "s1", service: "diagnosis" })).status).toBe(
      500,
    );
  });

  test("POST is 405", async () => {
    const r = await callRoute(route, { method: "POST", body: {} });
    expect(r.status).toBe(405);
  });
});

const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";
const SESSION_OTHER = "99999999-9999-4999-8999-999999999999";

describe("GET /api/console/coaching/report with itemId", () => {
  test("a failed audit write is a 500 for a row report too", async () => {
    kit.state.insertErrors.admin_access_logs = { code: "XX000" };
    kit.state.rows.performance_sessions = (f) =>
      matchRows([{ id: SESSION_A, profile_id: "s1" }], f);
    kit.state.rows.performance_reports = (f) =>
      matchRows(
        [
          {
            id: "d",
            session_id: SESSION_A,
            report_type: "design",
            sections: { sections: [{ label: "x", text: "설계" }] },
          },
        ],
        f,
      );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await get({
      studentId: "s1",
      service: "performance",
      itemId: SESSION_A,
    });
    expect(r.status).toBe(500);
    expect(r.body).not.toHaveProperty("design");
  });

  test("performance: opens the session of the row, not the newest one, and records the row id", async () => {
    kit.state.rows.performance_sessions = (f) =>
      matchRows(
        [
          { id: SESSION_A, profile_id: "s1" },
          { id: SESSION_B, profile_id: "s1" },
          { id: SESSION_OTHER, profile_id: "s2" },
        ],
        f,
      );
    kit.state.rows.performance_reports = (f) =>
      matchRows(
        [
          {
            id: "old",
            session_id: SESSION_A,
            report_type: "evaluation",
            created_at: "2026-09-01",
            score: 50,
            summary: "예전 세션",
            sections: { sections: [{ label: "x", text: "예전" }] },
          },
          {
            id: "new",
            session_id: SESSION_B,
            report_type: "evaluation",
            created_at: "2026-10-20",
            score: 80,
            summary: "최신 세션",
            sections: { sections: [{ label: "y", text: "최신" }] },
          },
        ],
        f,
      );
    const r = await get({
      studentId: "s1",
      service: "performance",
      itemId: SESSION_A,
    });
    expect(r.status).toBe(200);
    expect(coachingReportResponseSchema.parse(r.body)).toEqual({
      service: "performance",
      title: "수행평가 리포트",
      design: null,
      evaluation: {
        score: 50,
        summary: "예전 세션",
        sections: [{ label: "x", text: "예전" }],
      },
    });
    expect(audits()).toHaveLength(1);
    expect(audits()[0]?.row).toMatchObject({
      action: "report_view",
      meta: { service: "performance", itemId: SESSION_A },
    });
  });

  test("an id of another student's row answers like an out-of-scope student and leaves no record", async () => {
    kit.state.rows.performance_sessions = (f) =>
      matchRows(
        [
          { id: SESSION_A, profile_id: "s1" },
          { id: SESSION_OTHER, profile_id: "s2" },
        ],
        f,
      );
    kit.state.rows.performance_reports = (f) =>
      matchRows(
        [
          {
            id: "e",
            session_id: SESSION_OTHER,
            report_type: "evaluation",
            score: 70,
            summary: "남의 리포트",
            sections: { sections: [{ label: "z", text: "남" }] },
          },
        ],
        f,
      );
    const foreign = await get({
      studentId: "s1",
      service: "performance",
      itemId: SESSION_OTHER,
    });
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
      teacher_id: "t",
    });
    const outOfScope = await get({ studentId: "s2", service: "performance" });
    expect(foreign.status).toBe(outOfScope.status);
    expect(foreign.body).toEqual(outOfScope.body);
    expect(audits()).toEqual([]);
  });

  test("an itemId that is not a uuid is 400", async () => {
    const r = await get({
      studentId: "s1",
      service: "performance",
      itemId: "p1",
    });
    expect(r.status).toBe(400);
  });

  describe("inquiry", () => {
    const baseSession = {
      profile_id: "s1",
      status: "completed",
      grade_label: "고2",
      semester: 1,
      career: "의사",
      area: "subject",
      subject: "생명과학",
      activity_name: null,
      growth_report_id: null,
      plan_item_id: null,
      reply_pending: false,
      selected_topic_id: "t1",
      final_report_id: null,
      generation_state: {},
      topic_round_count: 1,
      evaluation_count: 1,
      last_activity_at: "2026-10-05T00:00:00Z",
      completed_at: "2026-10-05T00:00:00Z",
    };
    const sessions = [
      // 더 오래된 줄: 설계 리포트만 있다
      {
        ...baseSession,
        id: SESSION_A,
        design_report_id: "d1",
        latest_evaluation_id: null,
        created_at: "2026-10-01T00:00:00Z",
      },
      // 가장 최근 줄: 설계와 결과가 다 있다
      {
        ...baseSession,
        id: SESSION_B,
        design_report_id: "d2",
        latest_evaluation_id: "e2",
        created_at: "2026-11-01T00:00:00Z",
      },
      {
        ...baseSession,
        id: SESSION_OTHER,
        profile_id: "s2",
        design_report_id: "d3",
        latest_evaluation_id: null,
        created_at: "2026-11-02T00:00:00Z",
      },
    ];
    const designSections = {
      verifiability: "검증 가능",
      sections: [],
      sourceTable: [],
      searchPlan: [],
      interpretQuestions: { same: "a", different: "b", insufficient: "c" },
      scope: { minimum: [], optional: [] },
    };

    beforeEach(() => {
      kit.state.rows.inquiry_sessions = (f) => oneOrAll(sessions, f);
      kit.state.rows.inquiry_topics = (f) =>
        oneOrAll(
          [
            {
              id: "t1",
              profile_id: "s1",
              round: 1,
              idx: 1,
              link_kind: "followup",
              linkage_type: "direct",
              fit: "off",
              selected: true,
              detail: {
                title: "제목",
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
          f,
        );
      kit.state.rows.inquiry_assets = () => [];
      kit.state.rows.inquiry_reports = (f) =>
        oneOrAll(
          [
            ["d1", "s1"],
            ["d2", "s1"],
            ["d3", "s2"],
          ]
            .map(([id, profile_id]) => ({
              id,
              profile_id,
              report_type: "design",
              topic_id: "t1",
              submission_id: null,
              score: null,
              label: null,
              created_at: "2026-10-03T00:00:00Z",
              sections: designSections,
            }))
            .concat([
              {
                id: "e2",
                profile_id: "s1",
                report_type: "evaluation",
                topic_id: "t1",
                submission_id: "sub1",
                score: 72,
                label: "ready_with_minor_edits",
                created_at: "2026-10-04T00:00:00Z",
                sections: {
                  total: 71,
                  label: "revision_needed",
                  items: [],
                  coreErrors: [],
                  fixFirst: [],
                  mustFix: [],
                  checklist: [],
                  sources: [],
                  placeholders: {},
                } as unknown as typeof designSections,
              } as never,
            ]),
          f,
        );
      kit.state.rows.inquiry_submissions = (f) =>
        oneOrAll(
          [
            {
              id: "sub1",
              profile_id: "s1",
              revision: 3,
              sections: {},
              char_counts: {},
              is_draft: false,
              updated_at: "2026-10-04T00:00:00Z",
            },
          ],
          f,
        );
    });

    test("opens the session of the row, with the missing half as null, and records the row id", async () => {
      const r = await get({
        studentId: "s1",
        service: "inquiry",
        itemId: SESSION_A,
      });
      expect(r.status).toBe(200);
      expect(coachingReportResponseSchema.parse(r.body)).toMatchObject({
        service: "inquiry",
        design: { verifiability: "검증 가능" },
        evaluation: null,
      });
      expect(audits()[0]?.row).toMatchObject({
        action: "report_view",
        meta: { service: "inquiry", itemId: SESSION_A },
      });
    });

    test("another student's session id answers like an out-of-scope request", async () => {
      const r = await get({
        studentId: "s1",
        service: "inquiry",
        itemId: SESSION_OTHER,
      });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ code: "NOT_FOUND" });
      expect(audits()).toEqual([]);
    });
  });

  describe("growth", () => {
    const GROWTH_A = "33333333-3333-4333-8333-333333333333";
    const GROWTH_B = "44444444-4444-4444-8444-444444444444";
    const GROWTH_DRAFT = "55555555-5555-4555-8555-555555555555";
    const GROWTH_OTHER = "66666666-6666-4666-8666-666666666666";
    const report = {
      profile_id: "s1",
      status: "completed",
      current_step: 8,
      track: "고2",
      narrative_theme: "생명과학 탐구",
      grade_subthemes: null,
      stage: "탐색",
      axis_scores: null,
      consistency: null,
      signals: null,
      issued_at: "2026-10-01T00:00:00Z",
      activity_ids: [],
      step_state: {},
      last_activity_at: "2026-10-02T00:00:00Z",
    };
    const sectionsOf = (body: string) => [
      { id: "2-01", title: "탐구 주제", format: "text", body },
    ];

    beforeEach(() => {
      kit.state.rows.growth_profiles = (f) =>
        matchRows([{ profile_id: "s1" }], f);
      kit.state.rows.growth_reports = (f) =>
        matchRows(
          [
            {
              ...report,
              id: GROWTH_A,
              sections: sectionsOf("예전 회차"),
              created_at: "2026-09-01",
            },
            {
              ...report,
              id: GROWTH_B,
              sections: sectionsOf("최신 회차"),
              created_at: "2026-10-01",
            },
            {
              ...report,
              id: GROWTH_DRAFT,
              status: "draft",
              sections: null,
              created_at: "2026-11-01",
            },
            {
              ...report,
              id: GROWTH_OTHER,
              profile_id: "s2",
              sections: sectionsOf("남의 회차"),
              created_at: "2026-11-02",
            },
          ],
          f,
        );
    });

    test("opens the round of the row, not the newest, and records the row id", async () => {
      const r = await get({
        studentId: "s1",
        service: "growth",
        itemId: GROWTH_A,
      });
      expect(r.status).toBe(200);
      expect(coachingReportResponseSchema.parse(r.body)).toMatchObject({
        service: "growth",
        report: { sections: sectionsOf("예전 회차") },
      });
      expect(audits()[0]?.row).toMatchObject({
        action: "report_view",
        meta: { service: "growth", itemId: GROWTH_A },
      });
    });

    test.each([
      ["another student's round", GROWTH_OTHER],
      ["a round that is not completed", GROWTH_DRAFT],
    ])("%s answers like an out-of-scope request", async (_name, itemId) => {
      const r = await get({ studentId: "s1", service: "growth", itemId });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ code: "NOT_FOUND" });
      expect(audits()).toEqual([]);
    });
  });

  describe("selfeval", () => {
    const payload = JSON.parse(
      JSON.stringify(buildReport(sampleInput(), null).payload),
    );
    const SELF_A = "77777777-7777-4777-8777-777777777777";
    const SELF_B = "88888888-8888-4888-8888-888888888888";
    const SELF_FAILED = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    beforeEach(() => {
      kit.state.rows.selfeval_sessions = (f) =>
        matchRows(
          [
            { id: SELF_A, profile_id: "s1" },
            { id: SELF_B, profile_id: "s1" },
            { id: SELF_FAILED, profile_id: "s1" },
            { id: SESSION_OTHER, profile_id: "s2" },
          ],
          f,
        );
      kit.state.rows.selfeval_report_views = (f) =>
        matchRows(
          [
            {
              session_id: SELF_A,
              status: "ready",
              built_at: "2026-10-01T00:00:00Z",
              payload: {
                ...payload,
                cover: { ...payload.cover, subjectTitle: "예전" },
              },
            },
            {
              session_id: SELF_B,
              status: "ready",
              built_at: "2026-10-20T00:00:00Z",
              payload,
            },
            {
              session_id: SELF_FAILED,
              status: "failed",
              built_at: "2026-10-30T00:00:00Z",
              payload: {},
            },
            {
              session_id: SESSION_OTHER,
              status: "ready",
              built_at: "2026-11-01T00:00:00Z",
              payload,
            },
          ],
          f,
        );
    });

    test("opens the report of the row's session, not the newest, and records the row id", async () => {
      const r = await get({
        studentId: "s1",
        service: "selfeval",
        itemId: SELF_A,
      });
      expect(r.status).toBe(200);
      expect(coachingReportResponseSchema.parse(r.body)).toMatchObject({
        service: "selfeval",
        report: { cover: { subjectTitle: "예전" } },
      });
      expect(audits()[0]?.row).toMatchObject({
        action: "report_view",
        meta: { service: "selfeval", itemId: SELF_A },
      });
    });

    test.each([
      ["another student's session", SESSION_OTHER],
      ["a session whose report is not ready", SELF_FAILED],
    ])("%s answers like an out-of-scope request", async (_name, itemId) => {
      const r = await get({ studentId: "s1", service: "selfeval", itemId });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ code: "NOT_FOUND" });
      expect(audits()).toEqual([]);
    });
  });
});

describe("GET /api/console/coaching/report, goal monthly report", () => {
  // 이 순간은 서울에서는 12월 1일, 로스앤젤레스에서는 11월 30일이다.
  const NOW = new Date("2026-12-01T03:00:00Z");

  const goalStudent = (over: Record<string, unknown> = {}) => ({
    profile_id: "s1",
    ideal_university: "가나대",
    ideal_department: "경영학과",
    min_university: "다라대",
    min_department: "경영학과",
    status: "active",
    onboarded_at: "2026-09-10T00:00:00Z",
    actual_start_date: "2026-09-10",
    ...over,
  });

  const useGoalStudent = (over: Record<string, unknown> = {}) => {
    // 학생 한 행을 읽는 조회(maybeSingle)에는 행 하나를, 사용 여부와 목표군 조회에는 목록을 돌려준다.
    kit.state.rows.goal_students = (f) => {
      const rows = matchRows([goalStudent(over)], f);
      return typeof f.profile_id === "string" ? (rows[0] ?? null) : rows;
    };
  };

  const useZone = (timeZone: string | null) => {
    kit.state.rows.profiles = (f) => {
      const rows = matchRows(
        [{ id: "s1", name: "김서연", time_zone: timeZone }],
        f,
      );
      return typeof f.id === "string" ? (rows[0] ?? null) : rows;
    };
  };

  beforeEach(() => {
    vi.setSystemTime(NOW);
    useGoalStudent();
    useZone("America/Los_Angeles");
  });

  test("opens this month in the student's time zone with the month options, and records the month", async () => {
    const r = await get({ studentId: "s1", service: "goal" });
    expect(r.status).toBe(200);
    const body = coachingReportResponseSchema.parse(r.body);
    expect(body).toMatchObject({
      service: "goal",
      title: "목표관리 리포트",
      report: {
        period: "monthly",
        activePeriod: "2026-11",
        periodOptions: [
          { value: "2026-11", label: "이번 달 2026년 11월" },
          { value: "2026-10", label: "2026년 10월" },
          { value: "2026-09", label: "2026년 9월" },
        ],
      },
    });
    expect(audits()).toHaveLength(1);
    expect(audits()[0]?.row).toMatchObject({
      action: "report_view",
      meta: { service: "goal", period: "2026-11" },
    });
  });
  test("another month of the student's list opens that month and records it", async () => {
    const r = await get({
      studentId: "s1",
      service: "goal",
      period: "2026-10",
    });
    expect(r.status).toBe(200);
    expect(coachingReportResponseSchema.parse(r.body)).toMatchObject({
      service: "goal",
      report: { period: "monthly", activePeriod: "2026-10" },
    });
    expect(audits()[0]?.row).toMatchObject({
      action: "report_view",
      meta: { service: "goal", period: "2026-10" },
    });
  });

  test.each(["2026-13", "2026-1", "november", "2026-10-01"])(
    "the malformed month %s is a 400 with no audit row",
    async (period) => {
      const r = await get({ studentId: "s1", service: "goal", period });
      expect(r.status).toBe(400);
      expect(audits()).toEqual([]);
    },
  );

  test.each([
    ["before the student started", "2026-08"],
    ["after this month", "2026-12"],
  ])(
    "a month %s answers like an out-of-scope request",
    async (_name, period) => {
      const r = await get({ studentId: "s1", service: "goal", period });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ code: "NOT_FOUND" });
      expect(audits()).toEqual([]);
    },
  );

  test("another tenant's student is rejected before any report is built", async () => {
    const r = await get({
      studentId: "s9",
      service: "goal",
      period: "2026-10",
    });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(audits()).toEqual([]);
    expect(
      kit.state.reads.some((read) => read.table === "goal_daily_records"),
    ).toBe(false);
  });

  test.each([
    ["has not finished onboarding", { onboarded_at: null }],
    ["is waiting for cuts", { status: "awaiting_cuts" }],
  ])(
    "a student who %s has no monthly report (404 NO_REPORT)",
    async (_name, over) => {
      useGoalStudent(over);
      const r = await get({ studentId: "s1", service: "goal" });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({
        code: "NO_REPORT",
        detail: "열람할 리포트가 없습니다.",
      });
      expect(audits()).toEqual([]);
    },
  );

  test("a student with no time zone fails instead of falling back to a default", async () => {
    useZone(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await get({ studentId: "s1", service: "goal" });
    expect(r.status).toBe(500);
    expect(audits()).toEqual([]);
  });

  test("a failed audit write is a 500, so the monthly report is never shown unrecorded", async () => {
    kit.state.insertErrors.admin_access_logs = { code: "XX000" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await get({ studentId: "s1", service: "goal" });
    expect(r.status).toBe(500);
    expect(r.body).not.toHaveProperty("report");
  });
});
