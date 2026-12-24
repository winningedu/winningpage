// POST /api/inquiry/session
// Authorization: Bearer <access_token>
//
// 심화탐구 세션 부트스트랩 엔드포인트(명세 No.20, 21, 118, 개발계획 부록 A 1번). 요청, 응답 계약은 packages/shared/inquiry/session.ts 다.
//   요청  { action: "resume" } 또는
//         { action: "create", info: { gradeLabel, semester, career, area, subject, activityName } }
//   응답 200 { session: SessionView|null, profile: { gradeLabel, semester, career }|null,
//             quota: QuotaView, handoff: HandoffView|null, records: RecordCandidate[],
//             subjectCounts, assets: AssetView[], topics: TopicView[], gradeNote: string|null,
//             replyResent: boolean }
//
// 계약:
//   - 이용권이 없으면 403 NO_ENTITLEMENT. reply_pending 세션은 성장설계 회신을 다시 보낸다.
//   - resume 은 열린 세션(draft, in_progress)이 없으면 session null 이다.
//   - create 는 열린 세션이 있으면 그 세션의 info 를 갱신한다(설계 리포트가 있으면 SESSION_LOCKED,
//     자산이 있고 과목이 바뀌면 자산을 비운다). 없으면 잔여 회차가 0 일 때 QUOTA_EXHAUSTED 다.
//     차감은 첫 추천 성공 때 하며 여기서는 하지 않는다. student_profiles 는 쓰지 않는다.
//
// 오류(problem): INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_LOCKED 409, QUOTA_EXHAUSTED 429.
//   스쿨멘토는 403, 429 에 tenantReason(catch_all|disabled|outside_period|grace, 429 는 month_cap|term_cap)이 더 실린다.
//
// 요청 본문은 apps/api/_lib/inquiry/bootstrap.ts validateSessionBody 가 읽는다(오류 문구가 화면에 그대로 보인다).
// 판단은 _lib/inquiry/bootstrap.ts, views.ts, reply.ts 의 순수 함수로 검증한다.

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { INQUIRY_ERROR } from "@winning/shared/inquiry/contract.js";
import type { SessionResponse } from "@winning/shared/inquiry/session.js";
import { z } from "zod";
import { loadMemberTimeZone } from "#api/_lib/growth/memberZone.js";
import { completePlanItemFromProgram } from "#api/_lib/growth/plan/complete.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  sortRecordCandidates,
  subjectCounts,
} from "#api/_lib/inquiry/assets.js";
import {
  asGradeLabel,
  decideCreate,
  validateSessionBody,
} from "#api/_lib/inquiry/bootstrap.js";
import {
  buildHandoffView,
  inquiryProblem,
  loadHandoffSource,
  loadSessionParts,
  noEntitlement,
  readInquiryAccess,
  readInquiryQuota,
} from "#api/_lib/inquiry/compose.js";
import {
  createSession,
  loadAssets,
  loadGrowthReports,
  loadOpenSession,
  loadRecordCandidates,
  loadStudentProfile,
  replaceAssets,
  updateSessionInfo,
} from "#api/_lib/inquiry/db.js";
import { pickLatestCompleted } from "#api/_lib/inquiry/growthHandoff.js";
import { resendPendingReplies } from "#api/_lib/inquiry/reply.js";
import { gradeNote } from "#api/_lib/inquiry/stage.js";
import type {
  Area,
  Db,
  GrowthReportRow,
  SessionInfo,
  SessionRow,
} from "#api/_lib/inquiry/types.js";
import { toRecordCandidate } from "#api/_lib/inquiry/views.js";
import { tenantReasonExtra } from "#api/_lib/tenantUsage.js";
import { readChargeBasis } from "#api/_lib/usageBasis.js";

interface OpenInfo {
  id: string;
  designReportId: string | null;
  area: Area;
  subject: string | null;
  activityName: string | null;
  assetCount: number;
}

interface CreatedSession {
  row: SessionRow;
  /** 이 요청에서 이미 읽은 성장설계 회차. 수신 조립이 다시 읽지 않는다. */
  reports: GrowthReportRow[];
}

interface CreateArgs {
  db: Db;
  userId: string;
  info: SessionInfo;
  quotaRemaining: number | null;
  capReason: "month_cap" | "term_cap" | null | undefined;
  nowIso: string;
}

const guard = user({
  unhandledMessage: "심화탐구 세션을 불러오지 못했습니다.",
  logLabel: "inquiry/session",
  headers: { "Cache-Control": "no-store" },
});

async function describeOpen(
  db: Db,
  userId: string,
  open: SessionRow | null,
): Promise<OpenInfo | null> {
  if (!open) return null;
  return {
    id: open.id,
    designReportId: open.design_report_id,
    area: open.area,
    subject: open.subject,
    activityName: open.activity_name,
    assetCount: (await loadAssets(db, userId, open.id)).length,
  };
}

/** create 요청을 처리해 응답에 쓸 세션 행을 돌려준다. 막힌 경우는 problem 을 던진다. */
async function applyCreate(args: CreateArgs): Promise<CreatedSession> {
  const { db, userId, info, quotaRemaining, capReason, nowIso } = args;
  // 성장설계 회차는 열린 세션 판단과 함께 읽기 시작한다. 막힌 경우에는 쓰지 않고 버린다.
  const reportsRead = startEarly(loadGrowthReports(db, userId));
  // 동시 요청이 먼저 세션을 만들면 insert 가 null 을 돌려주므로 한 번 더 판단한다.
  for (let attempt = 0; attempt < 2; attempt++) {
    const open = await loadOpenSession(db, userId);
    const decision = decideCreate({
      openSession: await describeOpen(db, userId, open),
      quotaRemaining,
      info,
    });
    if (decision.kind === "locked") {
      throw inquiryProblem(
        409,
        INQUIRY_ERROR.SESSION_LOCKED,
        "설계 리포트가 만들어진 뒤에는 기본 정보를 바꿀 수 없어요.",
      );
    }
    if (decision.kind === "quota_exhausted") {
      throw inquiryProblem(
        429,
        INQUIRY_ERROR.QUOTA_EXHAUSTED,
        "남은 이용 횟수가 없어요. 이용권을 확인해 주세요.",
        tenantReasonExtra(capReason),
      );
    }
    if (decision.kind === "reuse" && decision.clearAssets) {
      await replaceAssets(db, userId, decision.sessionId, []);
    }
    const reports = await reportsRead;
    const latest = pickLatestCompleted(reports);
    if (decision.kind === "reuse") {
      const row = await updateSessionInfo(
        db,
        userId,
        decision.sessionId,
        info,
        latest?.id ?? null,
        nowIso,
      );
      return { row, reports };
    }
    const created = await createSession(
      db,
      userId,
      info,
      latest?.id ?? null,
      nowIso,
    );
    if (created) return { row: created, reports };
  }
  throw new Error("inquiry_sessions 생성 경쟁이 해소되지 않았습니다.");
}

export const session = userFactory
  .createApp()
  .post("/", guard, validate("json", z.unknown()), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const body = validateSessionBody(c.req.valid("json"));
    if (!body.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_BODY, body.reason);
    }
    const basis = await readChargeBasis(db, userId);
    const access = await readInquiryAccess(db, userId, basis);
    if (!access.allowed) throw noEntitlement(access.tenantReason);

    const nowIso = new Date().toISOString();
    // 회신 재전송(쓰기)과 이용 횟수 읽기는 서로 기다릴 필요가 없다.
    const [replyResent, quota] = await allInOrder(
      resendPendingReplies(db, userId, {
        complete: completePlanItemFromProgram,
      }),
      readInquiryQuota(db, userId, basis),
    );

    const created =
      body.body.action === "create"
        ? await applyCreate({
            db,
            userId,
            info: body.body.info,
            quotaRemaining: quota.quotaRemaining,
            capReason: quota.capReason,
            nowIso,
          })
        : null;
    const row = created ? created.row : await loadOpenSession(db, userId);

    // 수신 읽기는 학년을 몰라도 되므로 프로필, 후보, 세션 부품과 함께 시작한다. 조립만 프로필 뒤에 한다.
    const [profile, recordRows, parts, handoffSource, timeZone] =
      await allInOrder(
        loadStudentProfile(db, userId),
        loadRecordCandidates(db, userId),
        row ? loadSessionParts(db, userId, row) : Promise.resolve(null),
        loadHandoffSource(db, userId, created?.reports),
        loadMemberTimeZone(db, userId),
      );
    const records = recordRows.map(toRecordCandidate);
    // 학년은 세션 값이 우선이고 없으면 공용 프로필 값이다. 졸업과 N수는 학년으로 읽지 않는다.
    const grade = asGradeLabel(row?.grade_label ?? profile?.grade);

    return c.json({
      session: parts?.session ?? null,
      profile: profile
        ? {
            gradeLabel: profile.grade,
            semester: profile.semester,
            career: profile.career,
          }
        : null,
      quota: {
        quotaTotal: quota.quotaTotal,
        quotaUsed: quota.quotaUsed,
        quotaRemaining: quota.quotaRemaining,
        planEndsAt: quota.planEndsAt,
        planLabel: quota.planLabel,
      },
      handoff: buildHandoffView(handoffSource, {
        grade,
        target: row,
        nowIso,
        timeZone,
      }),
      records: sortRecordCandidates(records),
      subjectCounts: subjectCounts(records),
      assets: parts?.assets ?? [],
      topics: parts?.topics ?? [],
      gradeNote: grade ? gradeNote(grade) : null,
      replyResent,
    } satisfies SessionResponse);
  })
  .all("/", methodNotAllowed("POST"));
