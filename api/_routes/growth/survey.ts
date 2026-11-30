// GET, POST /api/growth/survey
// Authorization: Bearer <access_token>
//
// 성장설계 설문 엔드포인트(명세 No.118). 요청, 응답 계약은 shared/growth/survey.ts 다.
//   GET  시작 화면과 학생 조사 화면에 필요한 데이터를 한 번에 돌려준다.
//   POST 문항별 자동 저장(No.28, No.144). 미완 회차가 없으면 첫 저장 때 만든다.
//
// 계약:
//   - 직접 입력 활동은 /api/growth/manual-activity 가, student_profiles 초기값(profileInitial) 저장은
//     /api/student-profile 이 맡는다(서비스 역할이라 RLS 대신 라우트가 본인 행 범위를 건다).
//   - 클라이언트는 설문 저장을 직렬화하지 않아도 된다(RPC 가 답을 원자 병합한다).
//   - current_step 이 0 보다 큰 회차는 REPORT_LOCKED(409)로 막는다.
//
// GET 은 만료된 미완 회차를 보관 처리하는 쓰기를 한다. Hono 는 HEAD 를 GET 핸들러로 받으므로 HEAD 는 일을 하기 전에 405 로 막는다.
// 핸들러 본문은 DB 에 묶여 있어 조립 규칙은 api/_lib/growth/intake/surveyBootstrap.ts 의 순수 함수로 검증한다.

import type { Context } from "hono";
import type { z } from "zod";
import { GROWTH_ERROR } from "../../../shared/growth/contract.js";
import {
  type surveyBootstrapResponseSchema,
  surveyPostBody,
  type surveySaveResponseSchema,
} from "../../../shared/growth/survey.js";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { fetchStudentRow } from "../../_lib/goal/repo.js";
import {
  GROWTH_SETTING_KEYS,
  GrowthSettingError,
  parseSufficiencyThresholds,
  readGrowthSetting,
} from "../../_lib/growth/intake/appSettings.js";
import { readEntitlement } from "../../_lib/growth/intake/entitlement.js";
import {
  countAnswered,
  validateSurveyPatch,
} from "../../_lib/growth/intake/survey.js";
import {
  assertReportWritable,
  buildSurveyBootstrap,
  pickOpenReport,
  REPORT_LOCKED_MESSAGE,
  type SurveyActivityRow,
  type SurveyReportRow,
  stripNullKeys,
} from "../../_lib/growth/intake/surveyBootstrap.js";
import { loadMemberTimeZone } from "../../_lib/growth/memberZone.js";
import type { SurveyAnswers } from "../../_lib/growth/types.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { ProblemError, problemResponse } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { tenantReasonExtra } from "../../_lib/tenantUsage.js";
import type { UserEnv } from "../../_lib/types.js";

type Db = UserEnv["Variables"]["supabaseAdmin"];

const REPORT_COLUMNS =
  "id,status,current_step,track,step_state,survey_answers,activity_ids,grade_inputs,ledger_id,ledger_reversed_at,model_attempt_count,issued_at,last_activity_at,created_at";

const ACTIVITY_COLUMNS =
  "id,source_program,status,grade_label,semester,subject_group,subject,sources";

const guard = user({
  unhandledMessage: "성장설계 설문 저장에 실패했습니다.",
  logLabel: "growth/survey",
  headers: { "Cache-Control": "no-store" },
});

// GET 은 쓰기를 하므로 HEAD 를 받지 않는다. 405 의 Allow 도 HEAD 를 빼고 낸다.
const ALLOW = "GET, POST";

function notAllowed(c: Context): Response {
  c.header("Allow", ALLOW);
  return problemResponse(
    c,
    405,
    "Method not allowed",
    PROBLEM_CODE.METHOD_NOT_ALLOWED,
  );
}

const rejectHead = userFactory.createMiddleware(async (c, next) => {
  if (c.req.method === "HEAD") return notAllowed(c);
  await next();
});

function readThresholds(db: Db) {
  return readGrowthSetting(
    async (key) => {
      const { data, error } = await db
        .from("app_settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    GROWTH_SETTING_KEYS.sufficiencyThresholds,
    parseSufficiencyThresholds,
  );
}

/** 만료된 미완 회차는 보관 처리해 학생당 미완 1개 제약을 풀어 둔다. */
async function archiveExpired(
  db: Db,
  userId: string,
  expiredIds: string[],
  nowIso: string,
) {
  if (expiredIds.length === 0) return;
  const { error } = await db
    .from("growth_reports")
    .update({ status: "archived", updated_at: nowIso })
    .eq("profile_id", userId)
    .in("id", expiredIds);
  if (error) throw error;
}

async function bootstrap(
  db: Db,
  userId: string,
): Promise<z.output<typeof surveyBootstrapResponseSchema>> {
  const nowIso = new Date().toISOString();
  // 설정, 이용권, 본인 행 읽기, 목표관리 행, 시간대는 모두 사용자로 정해져 함께 시작하고, 결과는 확인 순서대로 본다.
  const thresholdsRead = startEarly(readThresholds(db));
  const entitlementRead = startEarly(readEntitlement(db, userId));
  const rowsRead = startEarly(
    Promise.all([
      db
        .from("student_profiles")
        .select("*")
        .eq("profile_id", userId)
        .maybeSingle(),
      db
        .from("growth_reports")
        .select(REPORT_COLUMNS)
        .eq("profile_id", userId)
        .order("last_activity_at", { ascending: false }),
      db
        .from("diagnosis_reports")
        .select("snapshot")
        .eq("profile_id", userId)
        .order("diagnosed_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db
        .from("activity_records")
        .select(ACTIVITY_COLUMNS)
        .eq("profile_id", userId),
      db
        .from("growth_profiles")
        .select("survey_answers")
        .eq("profile_id", userId)
        .maybeSingle(),
    ]),
  );
  const goalRead = startEarly(fetchStudentRow(db, userId));
  const zoneRead = startEarly(loadMemberTimeZone(db, userId));

  let thresholds: { enough: number };
  try {
    thresholds = await thresholdsRead;
  } catch (e) {
    if (e instanceof GrowthSettingError) {
      console.error("growth/survey 설정 오류:", e);
      throw new ProblemError(
        500,
        "성장설계 설정을 읽지 못했습니다.",
        "SETTING_MISSING",
      );
    }
    throw e;
  }
  const entitlement = await entitlementRead;
  const [profileRes, reportsRes, diagnosisRes, activitiesRes, growthRes] =
    await rowsRead;
  for (const r of [
    profileRes,
    reportsRes,
    diagnosisRes,
    activitiesRes,
    growthRes,
  ]) {
    if (r.error) throw r.error;
  }
  const goalStudent = await goalRead;

  const { body, expiredIds } = buildSurveyBootstrap({
    entitlement,
    profile: profileRes.data,
    reports: (reportsRes.data ?? []) as SurveyReportRow[],
    diagnosisSnapshot: diagnosisRes.data?.snapshot ?? null,
    goalStudent,
    activityRows: (activitiesRes.data ?? []) as SurveyActivityRow[],
    thresholds,
    previousSurveyAnswers: growthRes.data?.survey_answers ?? null,
    nowIso,
    timeZone: await zoneRead,
  });
  await archiveExpired(db, userId, expiredIds, nowIso);
  return body;
}

/** 미완 행 조회. GET 과 같은 규칙(pickOpenReport)으로 재사용 대상을 고른다. */
async function loadOpenReport(db: Db, userId: string, nowIso: string) {
  const { data, error } = await db
    .from("growth_reports")
    .select(REPORT_COLUMNS)
    .eq("profile_id", userId)
    .in("status", ["draft", "in_progress"]);
  if (error) throw error;
  return pickOpenReport((data ?? []) as SurveyReportRow[], nowIso);
}

function saved(
  reportId: string,
  answers: unknown,
  savedAt: string,
): z.output<typeof surveySaveResponseSchema> {
  const { answered, total } = countAnswered(answers);
  return { reportId, answered, total, savedAt };
}

/** 잠금 가드를 통과한 회차에 RPC 로 답을 원자 병합하고 응답 본문을 돌려준다. */
async function mergeAndRespond(
  db: Db,
  userId: string,
  open: SurveyReportRow,
  patch: SurveyAnswers,
  nowIso: string,
) {
  const guarded = assertReportWritable(open);
  if (!guarded.ok) {
    throw new ProblemError(409, guarded.message, guarded.code);
  }
  // null 값(문항 비우기)은 RPC 가 jsonb_strip_nulls 로 지운다.
  const { data, error } = await db.rpc("fn_growth_merge_survey_answers", {
    p_report_id: open.id,
    p_profile_id: userId,
    p_patch: patch,
  });
  if (error) throw error;
  if (data === null) {
    // 가드 불일치(그 사이 생성이 시작됐거나 닫힘).
    throw new ProblemError(
      409,
      REPORT_LOCKED_MESSAGE,
      GROWTH_ERROR.REPORT_LOCKED,
    );
  }
  return saved(open.id, data, nowIso);
}

async function save(
  db: Db,
  userId: string,
  reportId: string | undefined,
  patch: SurveyAnswers,
) {
  const nowIso = new Date().toISOString();

  const { open, expiredIds } = await loadOpenReport(db, userId, nowIso);
  await archiveExpired(db, userId, expiredIds, nowIso);

  if (reportId && open?.id !== reportId) {
    throw new ProblemError(
      409,
      "이미 닫힌 회차예요. 처음부터 다시 시작해 주세요.",
      "REPORT_NOT_OPEN",
    );
  }
  if (open) return mergeAndRespond(db, userId, open, patch, nowIso);

  // 새 회차는 이용권이 있어야 만든다. 차감은 여기서 하지 않는다(4단계 생성 성공 시 차감).
  const entitlement = await readEntitlement(db, userId);
  if (!entitlement.hasAccess || entitlement.quotaRemaining === 0) {
    throw new ProblemError(
      403,
      "이용권이 없어요. 성장설계는 이용권 1회로 리포트 하나를 만들어요.",
      "NO_ENTITLEMENT",
      tenantReasonExtra(entitlement.tenantReason),
    );
  }

  const { data, error } = await db
    .from("growth_reports")
    .insert({
      profile_id: userId,
      status: "draft",
      current_step: 0,
      survey_answers: stripNullKeys(patch),
      last_activity_at: nowIso,
    })
    .select("id,survey_answers")
    .single();
  if (error?.code === "23505") {
    // 동시 요청이 먼저 만들었다. 다시 조회해 그 행에 RPC 로 병합한다.
    const raced = await loadOpenReport(db, userId, nowIso);
    if (!raced.open) throw error;
    return mergeAndRespond(db, userId, raced.open, patch, nowIso);
  }
  if (error) throw error;
  return saved(data.id, data.survey_answers, nowIso);
}

export const survey = userFactory
  .createApp()
  .get("/", guard, rejectHead, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    return c.json(await bootstrap(db, me.id));
  })
  .post("/", guard, validate("json", surveyPostBody), async (c) => {
    const { reportId, answers } = c.req.valid("json");
    // 문항 키와 값의 규칙은 순수 함수가 가진다. 실패 사유가 그대로 응답 문구다.
    const patch = validateSurveyPatch(answers);
    if (!patch.ok) {
      throw new ProblemError(400, patch.reason, GROWTH_ERROR.INVALID_BODY);
    }
    const { supabaseAdmin: db, user: me } = c.var;
    return c.json(await save(db, me.id, reportId, patch.patch));
  })
  .all("/", notAllowed);
