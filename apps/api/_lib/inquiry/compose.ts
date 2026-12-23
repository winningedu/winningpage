// 심화탐구 라우트가 같이 쓰는 DB 묶음 조회와 problem 보조. 라우트와 같은 이유로 단위 테스트하지 않고,
// 판단은 bootstrap, views, assets 의 순수 함수에 둔다.

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { INQUIRY_ERROR } from "@winning/shared/inquiry/contract.js";
import { loadMemberTimeZone } from "#api/_lib/growth/memberZone.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import {
  asGradeLabel,
  buildHandoffForSession,
} from "#api/_lib/inquiry/bootstrap.js";
import {
  loadAssets,
  loadDraftSubmission,
  loadGrowthReports,
  loadLatestRoundTopics,
  loadPendingDeepPlanItems,
  loadRecordsByIds,
} from "#api/_lib/inquiry/db.js";
import { pickLatestCompleted } from "#api/_lib/inquiry/growthHandoff.js";
import type {
  Area,
  AssetView,
  Db,
  GrowthReportRow,
  HandoffView,
  PlanItemRow,
  SessionRow,
  SessionView,
  SubmissionRow,
  TopicView,
} from "#api/_lib/inquiry/types.js";
import {
  toAssetView,
  toSessionView,
  toTopicView,
} from "#api/_lib/inquiry/views.js";
import {
  findProgramAccessRow,
  hasPaidServiceAccess,
  type QuotaSnapshot,
  readQuotaSnapshot,
  SERVICE_CONFIGS,
} from "#api/_lib/serviceAccess.js";
import {
  readTenantQuota,
  readTenantUsage,
  type TenantDenyReason,
  tenantReasonExtra,
  tenantReasonOf,
} from "#api/_lib/tenantUsage.js";
import type { UsageBasis } from "#api/_lib/types.js";
import { readChargeBasis } from "#api/_lib/usageBasis.js";

export interface SessionParts {
  session: SessionView;
  assets: AssetView[];
  topics: TopicView[];
  draft: SubmissionRow | null;
}

/** 수신 조립에 필요한 성장설계 읽기 결과. 완료 회차가 없으면 null. */
export interface HandoffSource {
  reports: GrowthReportRow[];
  planItems: PlanItemRow[];
}

/** 수신 8종 조립 입력. timeZone 은 회원 시간대(profiles.time_zone)다. */
export interface HandoffViewInput {
  grade: string | null;
  target: { area: Area; subject: string | null } | null;
  nowIso: string;
  timeZone: string;
}

/** 라우트가 던지는 도메인 problem. extra 는 problem 확장 멤버다(code, status 같은 표준 이름은 쓸 수 없다). */
export function inquiryProblem(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): ProblemError {
  return new ProblemError(status, message, code, extra);
}

export const NO_ENTITLEMENT_MESSAGE =
  "이용권이 없어요. 심화탐구는 이용권 1회로 세션 하나를 진행해요.";
export const SESSION_NOT_FOUND_MESSAGE = "세션을 찾을 수 없어요.";

/** 이용권이 없을 때의 403. tenantReason 은 기관 이용권에서만 실린다. */
export function noEntitlement(tenantReason: unknown): ProblemError {
  return inquiryProblem(
    403,
    INQUIRY_ERROR.NO_ENTITLEMENT,
    NO_ENTITLEMENT_MESSAGE,
    tenantReasonExtra(tenantReason),
  );
}

export function sessionNotFound(): ProblemError {
  return inquiryProblem(
    404,
    INQUIRY_ERROR.SESSION_NOT_FOUND,
    SESSION_NOT_FOUND_MESSAGE,
  );
}

function inquiryConfig() {
  const config = SERVICE_CONFIGS.inquiry;
  if (!config) throw new Error("SERVICE_CONFIGS.inquiry 가 없습니다.");
  return config;
}

/** 진입 판정과 거부 사유. tenantReason 은 기관 이용권에서만 채워진다. */
export async function readInquiryAccess(
  db: Db,
  userId: string,
  basis?: UsageBasis,
): Promise<{ allowed: boolean; tenantReason: TenantDenyReason | null }> {
  const { allowed, reason } = await hasPaidServiceAccess(
    db,
    userId,
    inquiryConfig(),
    basis,
  );
  return { allowed, tenantReason: tenantReasonOf(reason) };
}

export async function hasInquiryAccess(
  db: Db,
  userId: string,
): Promise<boolean> {
  return (await readInquiryAccess(db, userId)).allowed;
}

/** 회차 정보는 안내용이라 못 읽어도 진입을 막지 않는다(growth/survey 와 같은 취급). */
export async function readInquiryQuota(
  db: Db,
  userId: string,
  basis?: UsageBasis,
): Promise<QuotaSnapshot & { capReason?: "month_cap" | "term_cap" | null }> {
  let quota = await readQuotaSnapshot(db, userId, null);
  // 기관 이용권이면 기관 한도에서 읽는다. capReason 은 남은 횟수가 0 일 때의 사유다.
  if ((basis ?? (await readChargeBasis(db, userId))) === "tenant") {
    try {
      return readTenantQuota(await readTenantUsage(db, userId, "inquiry"));
    } catch (quotaError) {
      console.error("inquiry 기관 quota 조회 실패(무시):", quotaError);
      return quota;
    }
  }
  try {
    quota = await readQuotaSnapshot(
      db,
      userId,
      await findProgramAccessRow(db, userId, inquiryConfig()),
    );
  } catch (quotaError) {
    console.error("inquiry quota 조회 실패(무시):", quotaError);
  }
  return quota;
}

/**
 * 최신 완료 성장설계 회차와 그 회차의 대기 중 심화탐구 과제를 읽는다. 학년을 몰라도 읽을 수 있어 다른 읽기와 함께 시작한다.
 * 같은 요청에서 성장설계 회차를 이미 읽었으면 knownReports 로 다시 읽지 않는다.
 */
export async function loadHandoffSource(
  db: Db,
  userId: string,
  knownReports?: GrowthReportRow[],
): Promise<HandoffSource | null> {
  const reports = knownReports ?? (await loadGrowthReports(db, userId));
  const latest = pickLatestCompleted(reports);
  if (!latest) return null;
  return {
    reports,
    planItems: await loadPendingDeepPlanItems(db, userId, latest.id),
  };
}

/** 읽은 결과에서 수신 8종을 만든다. 완료 회차나 학년이 없으면 null. */
export function buildHandoffView(
  source: HandoffSource | null,
  input: HandoffViewInput,
): HandoffView | null {
  if (!source) return null;
  return buildHandoffForSession({
    reports: source.reports,
    planItems: source.planItems,
    sessionGrade: asGradeLabel(input.grade),
    target: input.target,
    nowIso: input.nowIso,
    timeZone: input.timeZone,
  });
}

/** 최신 완료 성장설계 회차의 수신 8종. 완료 회차나 학년이 없으면 null. */
export async function loadHandoffView(
  db: Db,
  userId: string,
  input: Omit<HandoffViewInput, "timeZone">,
): Promise<HandoffView | null> {
  const [source, timeZone] = await allInOrder(
    loadHandoffSource(db, userId),
    loadMemberTimeZone(db, userId),
  );
  return buildHandoffView(source, { ...input, timeZone });
}

export async function loadAssetViews(
  db: Db,
  userId: string,
  sessionId: string,
): Promise<AssetView[]> {
  const rows = await loadAssets(db, userId, sessionId);
  const recordIds = rows.flatMap((r) =>
    r.activity_record_id ? [r.activity_record_id] : [],
  );
  const records = await loadRecordsByIds(db, userId, recordIds);
  const topicById = new Map(records.map((r) => [r.id, r.topic]));
  return rows.map((r) => toAssetView(r, topicById));
}

/** 세션 행 하나에 딸린 자산, 최신 라운드 주제, 작성본 초안을 읽어 뷰로 묶는다. */
export async function loadSessionParts(
  db: Db,
  userId: string,
  row: SessionRow,
): Promise<SessionParts> {
  const [assets, topicRows, draft] = await Promise.all([
    loadAssetViews(db, userId, row.id),
    loadLatestRoundTopics(db, userId, row.id),
    loadDraftSubmission(db, userId, row.id),
  ]);
  return {
    session: toSessionView(row, {
      hasTopics: topicRows.length > 0,
      hasSubmissionDraft: draft !== null,
    }),
    assets,
    topics: topicRows.map(toTopicView),
    draft,
  };
}
