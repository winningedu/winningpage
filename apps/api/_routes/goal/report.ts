// GET /api/goal/report?type=weekly|monthly|direction&period=...&track=naesin|jeongsi&reportId=...&studentId=...
// (reportId는 type=direction 전용 — 저장된 goal_direction_reports 행의 id. period는
// weekly/monthly 전용으로 남는다.)
// Authorization: Bearer <access_token>
//
// 성장 리포트(#33 주간 / #34 월간) + 학습방향 리포트(#37 내신 / #38 정시) 단일 조회
// 엔드포인트. 하우스 스타일은 apps/api/_routes/goal/student.js·daily-record.js 그대로 따른다 —
// GET-only(조회형), 405 → 401(openGoalSession) → 미결제 200 {allowed:false} →
// 온보딩 게이트 409 → 400(쿼리 검증) → 500.
//
// studentId(선택, QA 시트 행210) — 학부모가 마이페이지 자녀 카드에서 자녀의 목표관리
// 성장 리포트를 열람하는 경로다. 생략하면 기존 동작 그대로(요청자 본인 리포트).
// 있으면 weekly/monthly 전용이다(direction은 이번 범위 밖 — 함께 오면 400). 요청자가
// 곧 그 학생이 아니면 fn_is_linked_pair(goalRepo.checkLinkedPair)로 approved 학부모-학생
// 쌍인지 서버가 재확인하고, 아니면 403 {error:{code:"NOT_LINKED", message}}(coded shape,
// apps/api/_lib/httpResponse.ts)를 돌려준다. 통과하면 그 뒤 파이프라인(이용권 allowed 판정 —
// 이번엔 요청자가 아니라 studentId 기준으로 다시 계산한다·온보딩 게이트·weekly/monthly
// 집계)은 본인 조회 경로와 완전히 동일하게 studentId를 대상으로 실행한다. 학부모 열람은
// 읽기 전용이고 buildGrowthReport 내부는 전부 조회(fetch*)뿐이라 건너뛸 부수효과가 없다
// (direction 전용 ensureDirectionReports의 저장은 direction 자체가 막혀 있어 자연히
// 도달하지 않는다).
// 승인된 쌍이어도 요청한 기간에 대해 fn_premium_parent_can_view 가 거짓이면 403 FORBIDDEN 이다.
//
// 집계 산술은 전부 packages/core/goal/report/aggregate.js(순수 함수, supabase 미의존)에
// 있다, 이 파일은 DB 조회(apps/api/_lib/goal/repo.ts), aggregate.js 입력 조립,
// insights.js 자연어 슬롯 → UI가 기대하는 report 응답 모양(GrowthReportBody.jsx /
// DirectionReportBody.jsx가 지금까지 goalReportMock.js에서 그대로 읽던 그 모양)으로
// 되돌리는 배선만 한다.
//
// 기간 경계는 순수 달력이다 — 주간 period='그 주 월요일 YMD',
// 월간 period='YYYY-MM'. 생략하면 오늘(학생 현지) 기준 이번 주/이번 달로 기본값 처리한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import {
  resolveMonthlyPeriod,
  resolveWeeklyPeriod,
  toNum,
} from "@winning/core/goal/report/aggregate.js";
import { ymdIn } from "@winning/core/time/day.js";
import { GOAL_ERROR } from "@winning/shared/goal/contract.js";
import { reportQuery } from "@winning/shared/goal/report.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  buildGoalDirectionReport,
  formatSubjectBadge,
} from "#api/_lib/goal/directionReport.js";
import {
  type DirectionReportDocument,
  directionReportDocumentSchema,
  type ReportKind,
} from "#api/_lib/goal/directionReportSchema.js";
import { buildGrowthReport, periodSpan } from "#api/_lib/goal/growthReport.js";
import { goalFail } from "#api/_lib/goal/problem.js";
import {
  checkLinkedPair,
  fetchStudentRow,
  getStudentTimeZone,
  hasGoalAccessFor,
  listGoalDirectionReports,
  narrowGoalSession,
  openGoalSession,
  saveGoalDirectionReport,
} from "#api/_lib/goal/repo.js";
import type { ReportStudent } from "#api/_lib/goal/types.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, problemResponse } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { canParentView } from "#api/_lib/premium/parentView.js";
import { tenantReasonExtra } from "#api/_lib/tenantUsage.js";

type ReportTrack = "naesin" | "jeongsi";

interface DirectionReportArgs {
  supabaseAdmin: SupabaseClient;
  profileId: string;
  student: ReportStudent;
  track: ReportTrack;
  reportIdParam: string | undefined;
  timeZone: string;
}

type DirectionSubjectReport = DirectionReportDocument["subjectReports"][number];

// ---------------------------------------------------------------------------
// 학습방향 리포트(내신/정시), QA 행301. 저장, 이력 기반(apps/api/_lib/goal/directionReport.ts
// 빌더 + goal_direction_reports 테이블). 조회 때마다 즉석 계산만 하던 이전 구현을
// 대체한다 — periodChips는 이제 회차 옵션이 아니라 저장된 리포트 목록(최신순),
// activePeriod/조회 파라미터는 그 리포트의 id(reportId)다.
// ---------------------------------------------------------------------------

/** track('naesin'|'jeongsi') → 빌더 kind('naesin'|'jungsi'). 철자가 다른 두 어휘를 여기서만 잇는다. */
function trackToKind(track: ReportTrack): ReportKind {
  return track === "jeongsi" ? "jungsi" : "naesin";
}

/**
 * 저장 리포트가 하나도 없는 학생(기존 학생, 마이그레이션 이전 온보딩) 대비 —
 * GET 조회 시 온보딩 원본값으로 1건을 즉석 생성해 저장한다(source_type='intake',
 * source_label='내 현재 위치'). 이후 조회부터는 이 저장된 행이 목록에 잡힌다.
 */
async function ensureDirectionReports(
  supabaseAdmin: SupabaseClient,
  profileId: string,
  student: ReportStudent,
  kind: ReportKind,
) {
  const existing = await listGoalDirectionReports(
    supabaseAdmin,
    profileId,
    kind,
  );
  if (existing.length > 0) return existing;

  const legacyEntry =
    kind === "naesin"
      ? { value: toNum(student.converted_grade) }
      : { value: toNum(student.current_mogo) };

  const { payload, snapshot } = buildGoalDirectionReport({
    kind,
    sourceType: "intake",
    sourceLabel: "내 현재 위치",
    grade: student.grade,
    naesinScores: student.naesin_scores,
    mockExamScores: student.mock_exam_scores,
    legacyEntry,
  });

  const saved = await saveGoalDirectionReport(supabaseAdmin, profileId, {
    kind,
    sourceType: "intake",
    sourceLabel: "내 현재 위치",
    payload,
    snapshot,
  });

  return [saved];
}

async function buildDirectionReport({
  supabaseAdmin,
  profileId,
  student,
  track,
  reportIdParam,
  timeZone,
}: DirectionReportArgs) {
  const kind = trackToKind(track);
  const reports = await ensureDirectionReports(
    supabaseAdmin,
    profileId,
    student,
    kind,
  );

  const chosen =
    reports.find((r) => String(r.id) === String(reportIdParam)) || reports[0];
  const parsed = directionReportDocumentSchema.safeParse(chosen.payload);
  if (!parsed.success) {
    // 값은 개인정보일 수 있어 경로만 남긴다.
    console.error(
      "goal/report stored direction payload invalid:",
      parsed.error.issues.map((issue) => issue.path.join(".")),
    );
    return null;
  }
  const payload = parsed.data;
  const nowYmd = ymdIn(new Date(), timeZone);

  const subjects = payload.subjectReports.map((s: DirectionSubjectReport) => ({
    key: s.key,
    name: s.label,
    grade: s.grade,
    percentile: s.percentile,
    pyramidLevel: s.pyramidLevel,
    zoneLabel: s.status,
    badge: formatSubjectBadge(kind, s.grade, s.percentile, s.score),
    body: s.direction,
    materials: s.books,
  }));

  const meta = `${payload.scaleMax}등급제 · ${nowYmd.replace(/-/g, ".")}`;

  return {
    tab: track,
    heading: chosen.source_label,
    meta,
    periodChips: reports.map((r) => ({
      value: String(r.id),
      label: r.source_label,
    })),
    activePeriod: String(chosen.id),
    scaleMax: payload.scaleMax,
    overallAverage: payload.overallAverage,
    summary: {
      meta,
      typeLabel: payload.studentType.title,
      body: payload.studentType.summary,
    },
    subjects,
  };
}

// ---------------------------------------------------------------------------
// 핸들러
// ---------------------------------------------------------------------------

const guard = user({
  unhandledMessage: "처리 중 오류가 발생했습니다.",
  logLabel: "goal/report",
  headers: { "Cache-Control": "no-store" },
});

export const report = userFactory
  .createApp()
  .get("/", guard, validate("query", reportQuery), async (c) => {
    try {
      const session = await openGoalSession(c);

      const { supabaseAdmin, profileId: requesterId } =
        narrowGoalSession(session);

      const query = c.req.valid("query");
      const { type, studentId } = query;
      if (studentId && type === "direction") {
        return goalFail(c, 400, {
          detail: "studentId는 weekly|monthly 조회에서만 사용할 수 있습니다.",
        });
      }

      // 학부모가 자녀 리포트를 여는 경로 — profileId를 요청자에서 자녀로 바꿔치기하기 전에
      // 먼저 승인된 쌍인지 서버가 재확인한다(UI 게이트인 fn_parent_children와는 별개 축).
      let profileId = requesterId;
      let allowed = session.allowed;
      if (studentId && studentId !== requesterId) {
        const linked = await checkLinkedPair(
          supabaseAdmin,
          requesterId,
          studentId,
        );
        if (!linked) {
          return problemResponse(
            c,
            403,
            "연결된 자녀가 아닙니다.",
            GOAL_ERROR.NOT_LINKED,
          );
        }
        profileId = studentId;
        allowed = await hasGoalAccessFor(supabaseAdmin, profileId);
      }

      // 조회형 규약 — student.js와 동일하게 미결제는 에러가 아니다.
      if (!allowed) {
        return c.json({
          allowed: false,
          // 자녀 열람(학부모)의 판정은 요청자 사유가 아니라서 싣지 않는다.
          ...(profileId === requesterId
            ? tenantReasonExtra(session.tenantReason)
            : {}),
        });
      }

      // 시간대 읽기는 학생 확인과 함께 시작한다. 확인이 막으면(409) 시간대 결과는 쓰지 않는다.
      const timeZoneRead = startEarly(
        getStudentTimeZone(supabaseAdmin, profileId),
      );
      const student = await fetchStudentRow(supabaseAdmin, profileId);

      // daily-record.js requireActiveStudent와 동일한 판정 순서 — 온보딩 미완료/컷 대기 학생은
      // 리포트를 만들 데이터 기반(rate/cut)이 없다.
      if (!student?.onboarded_at) {
        return goalFail(c, 409, { reason: "not_onboarded" });
      }
      if (student.status !== "active") {
        return goalFail(c, 409, { reason: "awaiting_cuts" });
      }

      const timeZone = await timeZoneRead;
      const nowYmd = ymdIn(new Date(), timeZone);

      if (type === "direction") {
        const track = query.track === "jeongsi" ? "jeongsi" : "naesin";
        const report = await buildDirectionReport({
          supabaseAdmin,
          profileId,
          student,
          track,
          reportIdParam: query.reportId,
          timeZone,
        });
        if (!report) {
          return goalFail(c, 500, { detail: "저장된 리포트를 읽지 못했어요." });
        }
        return c.json({ report });
      }

      // 학부모는 요청한 기간의 자료를 볼 수 있는지 판정받는다. 실패하면 아래 catch 가 500 으로 답한다.
      // 위의 연결 확인은 양방향이라 자녀가 학부모 것을 여는 경우는 판정하지 않는다.
      if (
        profileId !== requesterId &&
        (await isParentOfChild(supabaseAdmin, requesterId, profileId))
      ) {
        const period =
          type === "monthly"
            ? resolveMonthlyPeriod(query.period, nowYmd)
            : resolveWeeklyPeriod(query.period, nowYmd);
        const visible = await canParentView(
          supabaseAdmin,
          requesterId,
          profileId,
          periodSpan(period, timeZone),
        );
        if (!visible) {
          return problemResponse(
            c,
            403,
            "이 리포트는 학부모에게 공개되지 않아요.",
            PROBLEM_CODE.FORBIDDEN,
          );
        }
      }

      const report = await buildGrowthReport({
        supabaseAdmin,
        profileId,
        student,
        type,
        periodParam: query.period,
        nowYmd,
        timeZone,
      });
      return c.json({ report });
    } catch (error) {
      console.error("goal/report error:", error);
      return goalFail(c, 500, { detail: "처리 중 오류가 발생했습니다." });
    }
  })
  .all("/", methodNotAllowed("GET"));
