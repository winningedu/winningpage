// GET /api/console/coaching/report?studentId=&service=
//
// W9b 리포트 보기 전용. 학생이 쓰는 서비스의 가장 최근 저장 리포트를 학생 화면의 리포트 컴포넌트가 읽는 모양으로 돌려준다(인쇄와 내려받기 없음).
// 저장 값은 계약 스키마로 확인하고, 어긋나면 값 없이 경로만 남기고 404 NO_REPORT 로 답한다.
// 열람마다 report_view 접근 로그를 남기고(교 #66) 남기지 못하면 500 이라 리포트를 보여 주지 않는다.
// 범위는 코칭 조회와 같다. 목표관리는 저장된 학습방향 리포트(goal_direction_reports)를 보여 주고, 주간과 월간 성장 리포트는 저장본이 없어 싣지 않는다.

import { z } from "zod";
import {
  coachingReportQuerySchema,
  growthReportSchema,
  inquiryReportSchema,
  performanceReportSchema,
  type ReportView,
} from "../../../../shared/console/coaching/report.js";
import type { ServiceKey } from "../../../../shared/console/coaching.js";
import { COACHING_ERROR } from "../../../../shared/console/contract.js";
import { reportPayloadSchema } from "../../../../shared/selfeval/report.js";
import { diagnosisV3DocumentSchema } from "../../../../src/lib/diagnosis-v3/document.js";
import { SCHEMA_VERSION } from "../../../../src/lib/diagnosis-v3/version.js";
import type { Tables } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import {
  readAll,
  readLatest,
  readQuery,
} from "../../../_lib/console/directory.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import { loadServiceUsage } from "../../../_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "../../../_lib/console/studentScope.js";
import { formatSubjectBadge } from "../../../_lib/goal/directionReport.js";
import { directionReportDocumentSchema } from "../../../_lib/goal/directionReportSchema.js";
import {
  detailBody,
  type StoredReportRow,
} from "../../../_lib/growth/report/view.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";
import { asGradeLabel } from "../../../_lib/inquiry/bootstrap.js";
import { loadAssetViews } from "../../../_lib/inquiry/compose.js";
import {
  loadPlanItem,
  loadReport,
  loadSession,
  loadSubmission,
  loadTopic,
} from "../../../_lib/inquiry/db.js";
import { stageLabel, stageOf } from "../../../_lib/inquiry/stage.js";
import {
  primaryAssetOf,
  primaryReliability,
  toDesignView,
  toEvaluationView,
  toTopicView,
} from "../../../_lib/inquiry/views.js";
import type { Db } from "../../../_lib/types.js";

type PerformanceRow = Pick<
  Tables<"performance_reports">,
  "score" | "summary" | "sections"
>;

type DirectionRow = Pick<
  Tables<"goal_direction_reports">,
  "source_label" | "payload"
>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const performanceViewSchema = performanceReportSchema.pick({
  design: true,
  evaluation: true,
});

const inquiryViewSchema = inquiryReportSchema.pick({
  design: true,
  evaluation: true,
});

const growthViewSchema = growthReportSchema.shape.report;

const GROWTH_REPORT_COLUMNS =
  "id, status, current_step, track, narrative_theme, grade_subthemes, stage, axis_scores, consistency, sections, signals, issued_at, activity_ids, step_state, last_activity_at, created_at";

/**
 * 저장된 학습방향 리포트를 학생 학습방향 리포트 본문의 모양으로 바꾼다(goal/report 와 같은 배지와 요약).
 * 메타는 등급제만 싣는다. payload 가 계약 모양이 아니면 경로만 남기고 undefined 다.
 */
function directionView(row: DirectionRow) {
  const parsed = directionReportDocumentSchema.safeParse(row.payload);
  if (!parsed.success) {
    logInvalid("goal", parsed.error);
    return undefined;
  }
  const payload = parsed.data;
  const meta = `${payload.scaleMax}등급제`;
  return {
    heading: row.source_label,
    meta,
    scaleMax: payload.scaleMax,
    summary: {
      meta,
      typeLabel: payload.studentType.title,
      body: payload.studentType.summary,
    },
    subjects: payload.subjectReports.map((s) => ({
      key: s.key,
      name: s.label,
      grade: s.grade,
      zoneLabel: s.status,
      badge: formatSubjectBadge(payload.kind, s.grade, s.percentile),
      body: s.direction,
      materials: s.books,
    })),
  };
}

const legacyDiagnosisSchema = z.object({
  payload: z.record(z.string(), z.unknown()),
  snapshot: z.object({
    profile: z.object({ gradeLevel: z.unknown() }).optional(),
  }),
});

/** 값은 개인정보일 수 있어 어긋난 경로만 남긴다. */
function logInvalid(service: ServiceKey, error: z.ZodError) {
  console.error(
    `[console/coaching/report] stored ${service} report invalid:`,
    error.issues.map((issue) => issue.path.join(".")),
  );
}

const TITLE: Record<ServiceKey, string> = {
  diagnosis: "학습진단 리포트",
  goal: "목표관리 리포트",
  growth: "성장설계 리포트",
  performance: "수행평가 리포트",
  selfeval: "자기평가 리포트",
  inquiry: "심화탐구 리포트",
};

/**
 * 리포트가 있는 가장 최근 심화탐구 세션의 설계 리포트와 평가 리포트. 학생 보관함 상세(inquiry/reports)와 같은 도우미로 조립한다.
 * 세션이나 주제가 없으면 null 이다.
 */
async function loadInquiryReports(
  admin: Db,
  studentId: string,
  itemId?: string,
) {
  const sessions = await readAll<
    Pick<
      Tables<"inquiry_sessions">,
      "id" | "created_at" | "design_report_id" | "latest_evaluation_id"
    >
  >(
    admin,
    "inquiry_sessions",
    "id, created_at, design_report_id, latest_evaluation_id",
    (q) => q.eq("profile_id", studentId),
  );
  // 줄 id 는 이 학생의 세션일 때만 연다. 없으면 리포트가 있는 가장 최근 세션이다.
  const newest =
    itemId === undefined
      ? sessions
          .filter((s) => s.design_report_id || s.latest_evaluation_id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
      : sessions.find((s) => s.id === itemId);
  if (!newest) return null;
  const row = await loadSession(admin, studentId, newest.id);
  if (!row) return null;

  const [assets, topicRow, planItem, designRow, evaluationRow] =
    await Promise.all([
      loadAssetViews(admin, studentId, row.id),
      row.selected_topic_id
        ? loadTopic(admin, studentId, row.selected_topic_id)
        : null,
      row.plan_item_id
        ? loadPlanItem(admin, studentId, row.plan_item_id)
        : null,
      row.design_report_id
        ? loadReport(admin, studentId, row.design_report_id)
        : null,
      row.latest_evaluation_id
        ? loadReport(admin, studentId, row.latest_evaluation_id)
        : null,
    ]);
  const evaluated = evaluationRow?.submission_id
    ? await loadSubmission(admin, studentId, evaluationRow.submission_id)
    : null;

  const topic = topicRow ? toTopicView(topicRow) : null;
  const grade = asGradeLabel(row.grade_label);
  const design =
    designRow && topic && grade
      ? toDesignView(designRow, {
          topic,
          primaryAsset: primaryAssetOf(assets),
          reliability: primaryReliability(assets),
          planItemTitle: planItem?.title ?? null,
          stageLabel: stageLabel(stageOf(grade)),
        })
      : null;
  const evaluation =
    evaluationRow && evaluated
      ? toEvaluationView(evaluationRow, evaluated.revision)
      : null;
  return design || evaluation ? { design, evaluation } : null;
}

export async function loadServiceReport(
  admin: Parameters<typeof readAll>[0],
  service: ServiceKey,
  studentId: string,
  itemId?: string,
): Promise<ReportView | null> {
  switch (service) {
    case "diagnosis": {
      const row = await readLatest<
        Pick<
          Tables<"diagnosis_reports">,
          "schema_version" | "diagnosed_at" | "payload" | "snapshot"
        >
      >(
        admin,
        "diagnosis_reports",
        "schema_version, diagnosed_at, payload, snapshot",
        (q) => q.eq("profile_id", studentId),
      );
      if (!row) return null;
      if (row.schema_version === SCHEMA_VERSION) {
        const parsed = diagnosisV3DocumentSchema.safeParse(row.payload);
        if (!parsed.success) {
          logInvalid("diagnosis", parsed.error);
          return null;
        }
        return {
          service,
          title: TITLE[service],
          report: {
            schema_version: row.schema_version,
            diagnosed_at: row.diagnosed_at,
            payload: parsed.data,
            snapshot: null,
          },
        };
      }
      // 옛 리포트는 문서 스키마가 없어 객체인지만 본다. snapshot 은 학년 답(빈 학년 채우기)만 싣는다.
      const legacy = legacyDiagnosisSchema.safeParse(row);
      if (!legacy.success) {
        logInvalid("diagnosis", legacy.error);
        return null;
      }
      const gradeLevel = legacy.data.snapshot.profile?.gradeLevel;
      return {
        service,
        title: TITLE[service],
        report: {
          schema_version: row.schema_version,
          diagnosed_at: row.diagnosed_at,
          payload: legacy.data.payload,
          snapshot: { profile: { gradeLevel } },
        },
      };
    }
    case "growth": {
      const row = await readLatest<StoredReportRow>(
        admin,
        "growth_reports",
        GROWTH_REPORT_COLUMNS,
        (q) => {
          const owned = q.eq("profile_id", studentId).eq("status", "completed");
          return itemId === undefined ? owned : owned.eq("id", itemId);
        },
      );
      if (!row) return null;
      const ids = row.activity_ids ?? [];
      const activities =
        ids.length === 0
          ? []
          : await readAll<
              Pick<Tables<"activity_records">, "grade_label" | "semester">
            >(admin, "activity_records", "grade_label, semester", (q) =>
              q.eq("profile_id", studentId).in("id", ids),
            );
      // 학생 본인 보기와 같은 조립이다(학부모 보기처럼 성적 섹션을 빼지 않는다). 실천 계획은 본문이 그리지 않아 싣지 않는다.
      const detail = detailBody(
        row,
        [],
        activities.map((a) => ({
          gradeLabel: a.grade_label,
          semester: a.semester,
        })),
        { parent: false },
      );
      const parsed = growthViewSchema.safeParse(detail);
      if (!parsed.success) {
        logInvalid(service, parsed.error);
        return null;
      }
      return { service, title: TITLE[service], report: parsed.data };
    }
    case "performance": {
      const sessions = await readAll<
        Pick<Tables<"performance_sessions">, "id">
      >(admin, "performance_sessions", "id", (q) =>
        q.eq("profile_id", studentId),
      );
      const ids = sessions.map((s) => s.id);
      if (ids.length === 0) return null;
      // 줄 id 는 이 학생의 세션일 때만 연다(남의 세션 id 는 없는 것과 같다).
      if (itemId !== undefined && !ids.includes(itemId)) return null;
      const newest = await readLatest<
        Pick<Tables<"performance_reports">, "session_id">
      >(admin, "performance_reports", "session_id", (q) =>
        q
          .in("session_id", itemId === undefined ? ids : [itemId])
          .in("report_type", ["design", "evaluation"]),
      );
      if (!newest) return null;
      const latestOf = (reportType: string) =>
        readLatest<PerformanceRow>(
          admin,
          "performance_reports",
          "score, summary, sections",
          (q) =>
            q.eq("session_id", newest.session_id).eq("report_type", reportType),
        );
      const [design, evaluation] = await Promise.all([
        latestOf("design"),
        latestOf("evaluation"),
      ]);
      // 저장 봉투({ sections, structure, ... })에서 학생 화면이 그리는 칸만 꺼낸다(performance/reports 와 같은 규칙).
      const envelope = (row: PerformanceRow | undefined) =>
        isRecord(row?.sections) ? row.sections : {};
      const parsed = performanceViewSchema.safeParse({
        design: design ? { sections: envelope(design).sections } : null,
        evaluation: evaluation
          ? {
              score: evaluation.score ?? envelope(evaluation).score ?? null,
              summary: evaluation.summary ?? envelope(evaluation).summary ?? "",
              sections: envelope(evaluation).sections,
            }
          : null,
      });
      if (!parsed.success) {
        logInvalid(service, parsed.error);
        return null;
      }
      return { service, title: TITLE[service], ...parsed.data };
    }
    case "inquiry": {
      const view = await loadInquiryReports(admin, studentId, itemId);
      if (!view) return null;
      const parsed = inquiryViewSchema.safeParse(view);
      if (!parsed.success) {
        logInvalid(service, parsed.error);
        return null;
      }
      return { service, title: TITLE[service], ...parsed.data };
    }
    case "selfeval": {
      const sessions = await readAll<Pick<Tables<"selfeval_sessions">, "id">>(
        admin,
        "selfeval_sessions",
        "id",
        (q) => q.eq("profile_id", studentId),
      );
      const ids = sessions.map((s) => s.id);
      if (ids.length === 0) return null;
      if (itemId !== undefined && !ids.includes(itemId)) return null;
      const { data, error } = await readQuery<
        Pick<Tables<"selfeval_report_views">, "payload">
      >(admin, "selfeval_report_views", "payload")
        .in("session_id", itemId === undefined ? ids : [itemId])
        .eq("status", "ready")
        .order("built_at", { ascending: false })
        .limit(1);
      if (error) throw new Error("selfeval_report_views latest read failed");
      const row = data?.[0];
      if (!row) return null;
      const parsed = reportPayloadSchema.safeParse(row.payload);
      if (!parsed.success) {
        logInvalid(service, parsed.error);
        return null;
      }
      return { service, title: TITLE[service], report: parsed.data };
    }
    case "goal": {
      const [naesin, jungsi] = await Promise.all([
        readLatest<DirectionRow>(
          admin,
          "goal_direction_reports",
          "source_label, payload",
          (q) => q.eq("profile_id", studentId).eq("kind", "naesin"),
        ),
        readLatest<DirectionRow>(
          admin,
          "goal_direction_reports",
          "source_label, payload",
          (q) => q.eq("profile_id", studentId).eq("kind", "jungsi"),
        ),
      ]);
      if (!naesin && !jungsi) return null;
      const naesinView = naesin ? directionView(naesin) : null;
      const jeongsiView = jungsi ? directionView(jungsi) : null;
      if (naesinView === undefined || jeongsiView === undefined) return null;
      return {
        service,
        title: TITLE[service],
        naesin: naesinView,
        jeongsi: jeongsiView,
      };
    }
  }
}

const guard = consoleAuth({
  unhandledMessage: "리포트를 불러오지 못했습니다.",
  logLabel: "[console/coaching/report]",
  headers: { "Cache-Control": "no-store" },
});

export const coachingReport = consoleFactory
  .createApp()
  .get("/", guard, validate("query", coachingReportQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId, service, itemId } = c.req.valid("query");
    await requireScopedEnrollment(admin, actor, studentId);

    const used =
      (await loadServiceUsage(admin, [studentId])).get(studentId) ?? [];
    const report = used.includes(service)
      ? await loadServiceReport(admin, service, studentId, itemId)
      : null;
    // 줄 id 로 연 리포트가 없으면 남의 줄이거나 없는 줄이라 범위 밖과 같은 404 NOT_FOUND 로 답한다(있는지 알려 주지 않는다).
    if (!report && itemId !== undefined) throw outOfScope();
    if (!report) {
      throw new ProblemError(
        404,
        "열람할 리포트가 없습니다.",
        COACHING_ERROR.NO_REPORT,
      );
    }

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "report_view",
        resourceKey: "coachingReport",
        targetId: studentId,
        meta: itemId === undefined ? { service } : { service, itemId },
      },
    );
    return c.json(report);
  })
  .all("/", methodNotAllowed("GET"));
