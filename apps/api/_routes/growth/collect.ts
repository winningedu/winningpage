// POST /api/growth/collect
// Authorization: Bearer <access_token>
//
// 성장설계 자료 수집 엔드포인트(명세 No.118). action 네 갈래. 요청, 응답 계약은 packages/shared/growth/collect.ts 다.
//   summary    활동 집계와 성적 입력 정리. 읽기 전용이라 어떤 테이블에도 쓰지 않는다(No.37~51, No.113)
//              응답 { reportId, summary, activities }
//   commit     리포트 만들기 시점에 집계를 회차에 고정한다(fn_growth_commit_collect)
//              응답 { reportId, summary, committed: true }
//   upload-url 업로드 메타 등록과 서명 업로드 URL 발급(No.42, No.122)
//              응답 { uploadId, bucket, path, token, signedUrl }
//   extract    업로드 파일에서 네 항목 추출(No.43, No.145)
//              응답 { uploadId, status, extracted?, error?, activityId? }
//
// 계약: 클라이언트는 추출이 끝나면 summary 를 다시 불러 집계를 갱신하고, commit 시점의 집계가
// 고정된다. 추출로 생긴 활동은 회차 activity_ids 에 따로 덧붙이지 않는다.
// 오류: 400 VALIDATION_FAILED, 400 INVALID_BODY(업로드 내용 규칙), 415 UNSUPPORTED_MIME, 413 FILE_TOO_LARGE,
// 404 NO_OPEN_REPORT, 409 UPLOAD_LIMIT, 404 UPLOAD_NOT_FOUND, 409 UPLOAD_NOT_PENDING, 410 UPLOAD_OBJECT_MISSING,
// 422 RECORD_BOOK_DETECTED(파일 이름이나 내용이 생활기록부), 409 UPLOADS_PENDING, 409 REPORT_LOCKED, 502 EXTRACTION_UPSTREAM_FAILED, 504 EXTRACTION_TIMEOUT, 500 SETTING_MISSING.
//
// 핸들러 본문은 DB, Storage, Gemini 에 묶여 있어 판단 로직은 _lib/growth/intake 의 순수 함수
// (extractOutcome, collectSummary)에서 검증하고, 라우트 테스트는 그 함수들을 가짜로 바꿔 분기를 본다.
// extract 의 실패 응답은 던지지 않고 돌려준다. try 안에서 던지면 catch 가 업로드 행을 "내부 오류" 로 덮어쓴다.

import {
  type AggregateInput,
  collectBody,
  type collectCommitResponseSchema,
  type collectSummaryResponseSchema,
  type extractResponseSchema,
  type uploadUrlResponseSchema,
} from "@winning/shared/growth/collect.js";
import { GROWTH_ERROR } from "@winning/shared/growth/contract.js";
import type { z } from "zod";
import { scheduleAfterResponse } from "#api/_lib/afterResponse.js";
import { createAiTrace } from "#api/_lib/ai/telemetry/trace.js";
import { must, mustHave } from "#api/_lib/db/must.js";
import { GrowthSettingError } from "#api/_lib/growth/intake/appSettings.js";
import {
  applyOutcome,
  claimUpload,
  computeSummary,
  findOpenReportId,
  loadUploads,
  markOriginalLeft,
  updateProcessing,
} from "#api/_lib/growth/intake/collectDb.js";
import { uploadQuotaLeft } from "#api/_lib/growth/intake/collectSummary.js";
import {
  ALLOWED_UPLOAD_MIME,
  originalLeftError,
  uploadObjectPath,
  validateUploadRequest,
} from "#api/_lib/growth/intake/extraction.js";
import {
  exceedsUploadLimit,
  toActivityView,
} from "#api/_lib/growth/intake/extractOutcome.js";
import {
  BUCKET,
  EXTRACTION_FAILURES,
  runExtraction,
} from "#api/_lib/growth/intake/extractRunner.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import type { Db } from "#api/_lib/types.js";

type UploadBody = Extract<
  z.output<typeof collectBody>,
  { action: "upload-url" }
>;
type ExtractBody = Extract<z.output<typeof collectBody>, { action: "extract" }>;

const guard = user({
  unhandledMessage: "성장설계 활동 집계에 실패했어요.",
  logLabel: "growth/collect",
  headers: { "Cache-Control": "no-store" },
});

// ---------------------------------------------------------------------------
// summary, commit
// ---------------------------------------------------------------------------

async function summarize(
  db: Db,
  userId: string,
  reportId: string,
  body: AggregateInput,
): Promise<z.output<typeof collectSummaryResponseSchema>> {
  const { summary, rows } = await computeSummary(db, userId, body);
  return { reportId, summary, activities: toActivityView(rows) };
}

async function commit(
  db: Db,
  userId: string,
  reportId: string,
  body: AggregateInput,
): Promise<z.output<typeof collectCommitResponseSchema>> {
  const { summary } = await computeSummary(db, userId, body);
  if (summary.uploadsPending > 0) {
    throw new ProblemError(
      409,
      "아직 처리 중인 파일이 있어요. 추출을 끝내거나 잠시 뒤 다시 시도해 주세요.",
      "UPLOADS_PENDING",
      { uploads: summary.uploads },
    );
  }
  const committed = must(
    await db.rpc("fn_growth_commit_collect", {
      p_report_id: reportId,
      p_profile_id: userId,
      p_track: body.track,
      p_grade_inputs: summary.gradeInputs,
      p_activity_ids: summary.analysisActivityIds,
    }),
    "fn_growth_commit_collect 실패",
  );
  if (committed !== true) {
    throw new ProblemError(
      409,
      "리포트 생성이 시작된 회차는 다시 집계할 수 없어요.",
      GROWTH_ERROR.REPORT_LOCKED,
    );
  }
  // survey_answers 는 건드리지 않는다. 트랙만 프로필에 맞춰 둔다.
  must(
    await db.from("growth_profiles").upsert(
      {
        profile_id: userId,
        track: body.track,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "profile_id" },
    ),
    "growth_profiles 갱신 실패",
  );
  return { reportId, summary, committed: true };
}

// ---------------------------------------------------------------------------
// upload-url
// ---------------------------------------------------------------------------

async function issueUploadUrl(
  db: Db,
  userId: string,
  upload: ReturnType<typeof uploadFromBody>,
): Promise<z.output<typeof uploadUrlResponseSchema>> {
  const limitMessage = "이 학기에는 파일을 10개까지 올릴 수 있어요.";
  const before = await loadUploads(db, userId);
  if (uploadQuotaLeft(before, upload.gradeLabel, upload.semester) === 0) {
    throw new ProblemError(409, limitMessage, "UPLOAD_LIMIT");
  }
  const inserted = mustHave(
    must(
      await db
        .from("growth_uploads")
        .insert({
          profile_id: userId,
          grade_label: upload.gradeLabel,
          semester: upload.semester,
          file_name: upload.fileName,
          mime_type: upload.mimeType,
          byte_size: upload.byteSize,
          consent_at: new Date().toISOString(),
          extraction_status: "pending",
        })
        .select("id")
        .single(),
      "growth_uploads 등록 실패",
    ),
    "growth_uploads 등록 실패",
  );
  // 동시 요청이 사전 조회를 함께 통과할 수 있어, insert 뒤 다시 세어 초과분을 되돌린다.
  const after = await loadUploads(db, userId);
  if (exceedsUploadLimit(after, upload.gradeLabel, upload.semester)) {
    must(
      await db
        .from("growth_uploads")
        .delete()
        .eq("id", inserted.id)
        .eq("profile_id", userId),
      "growth_uploads 되돌리기 실패",
    );
    throw new ProblemError(409, limitMessage, "UPLOAD_LIMIT");
  }
  const path = uploadObjectPath(userId, inserted.id, upload.ext);
  const signedResult = await db.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (signedResult.error || !signedResult.data) {
    // 발급 실패로 pending 행이 학기 상한을 잡아먹지 않게 방금 행을 지운다.
    const { error: rollbackError } = await db
      .from("growth_uploads")
      .delete()
      .eq("id", inserted.id)
      .eq("profile_id", userId);
    if (rollbackError)
      console.error("growth/collect 업로드 행 되돌리기 실패:", rollbackError);
    throw new Error(
      `서명 업로드 URL 발급 실패: ${signedResult.error?.message ?? "결과 없음"}`,
    );
  }
  const signed = signedResult.data;
  return {
    uploadId: inserted.id,
    bucket: BUCKET,
    path,
    token: signed.token,
    signedUrl: signed.signedUrl,
  };
}

/** 모양 검사를 통과한 본문에 업로드 내용 규칙(마임, 크기, 파일명)을 건다. 어기면 그 상태와 코드로 던진다. */
function uploadFromBody(body: UploadBody) {
  const checked = validateUploadRequest(body);
  if (!checked.ok) {
    const status =
      checked.code === "UNSUPPORTED_MIME"
        ? 415
        : checked.code === "FILE_TOO_LARGE"
          ? 413
          : checked.code === "RECORD_BOOK_DETECTED"
            ? 422
            : 400;
    throw new ProblemError(status, checked.reason, checked.code);
  }
  return checked.value;
}

// ---------------------------------------------------------------------------
// extract: 선점, 다운로드와 모델 호출, 결과 반영
// ---------------------------------------------------------------------------

async function extract(
  db: Db,
  userId: string,
  body: ExtractBody,
  startedAt: number,
): Promise<z.output<typeof extractResponseSchema> | ProblemError> {
  const row = await claimUpload(db, userId, body.uploadId);
  if (!row) {
    const exists = must(
      await db
        .from("growth_uploads")
        .select("id")
        .eq("id", body.uploadId)
        .eq("profile_id", userId)
        .maybeSingle(),
      "growth_uploads 조회 실패",
    );
    return exists
      ? new ProblemError(409, "이미 처리된 파일이에요.", "UPLOAD_NOT_PENDING")
      : new ProblemError(
          404,
          "업로드 기록을 찾을 수 없어요.",
          "UPLOAD_NOT_FOUND",
        );
  }
  const ext = ALLOWED_UPLOAD_MIME[row.mime_type];
  const path = ext ? uploadObjectPath(userId, row.id, ext) : null;
  const trace = createAiTrace({
    service: "growth",
    feature: "extract",
    targetKind: "growth_upload",
    targetId: row.id,
    profileId: userId,
  });
  // 행에 적힌 실패 사유. 원본을 지우지 못하면 이 뒤에 표시를 붙인다.
  let rowError: string | null = null;
  try {
    if (!path || row.grade_label == null || row.semester == null) {
      throw new Error(`growth_uploads 행이 올바르지 않습니다: ${row.id}`);
    }
    const extraction = await runExtraction(
      db,
      { ...row, grade_label: row.grade_label, semester: row.semester },
      path,
      startedAt,
      trace,
    );
    if (extraction.kind === "parsed") {
      if (!extraction.parse.ok) rowError = extraction.parse.reason;
      return await applyOutcome(
        db,
        userId,
        {
          uploadId: row.id,
          profileId: userId,
          fileName: row.file_name,
          gradeLabel: row.grade_label,
          semester: row.semester,
          now: new Date().toISOString(),
        },
        extraction.parse,
      );
    }
    const [status, code, reason, message] =
      EXTRACTION_FAILURES[extraction.kind];
    rowError = reason;
    await updateProcessing(db, userId, row.id, {
      extraction_status: "failed",
      extraction_error: reason,
      updated_at: new Date().toISOString(),
    });
    return new ProblemError(status, message, code);
  } catch (e) {
    // 예외로 끝나도 processing 에 갇히지 않게 실패로 돌려 둔다(기록 실패는 무시).
    rowError = "내부 오류";
    await updateProcessing(db, userId, row.id, {
      extraction_status: "failed",
      extraction_error: rowError,
      updated_at: new Date().toISOString(),
    }).catch(() => undefined);
    throw e;
  } finally {
    scheduleAfterResponse(() => trace.flush(db));
    // 원문 미보관: 성공, 실패, 예외 어느 경로든 객체를 지운다.
    if (path) {
      const { error: removeError } = await db.storage
        .from(BUCKET)
        .remove([path]);
      if (removeError) {
        console.error("growth/collect 원본 삭제 실패:", removeError);
        await markOriginalLeft(
          db,
          userId,
          row.id,
          originalLeftError(rowError),
        ).catch((e) => console.error("growth/collect 원본 남음 표시 실패:", e));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 라우트
// ---------------------------------------------------------------------------

export const collect = userFactory
  .createApp()
  .post("/", guard, validate("json", collectBody), async (c) => {
    const startedAt = Date.now();
    const body = c.req.valid("json");
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;

    // 업로드 내용 규칙은 회차 확인보다 먼저 본다(예전 순서).
    const upload = body.action === "upload-url" ? uploadFromBody(body) : null;

    const reportId = await findOpenReportId(db, userId);
    if (!reportId) {
      throw new ProblemError(
        404,
        "진행 중인 회차가 없어요. 학생 조사부터 시작해 주세요.",
        "NO_OPEN_REPORT",
      );
    }

    try {
      if (body.action === "summary") {
        return c.json(await summarize(db, userId, reportId, body));
      }
      if (body.action === "commit") {
        return c.json(await commit(db, userId, reportId, body));
      }
      if (body.action === "upload-url" && upload) {
        return c.json(await issueUploadUrl(db, userId, upload));
      }
      if (body.action === "extract") {
        const result = await extract(db, userId, body, startedAt);
        if (result instanceof ProblemError) throw result;
        return c.json(result);
      }
      throw new Error("알 수 없는 action");
    } catch (e) {
      if (!(e instanceof GrowthSettingError)) throw e;
      console.error("growth/collect 설정 오류:", e);
      throw new ProblemError(
        500,
        "성장설계 설정을 읽지 못했어요.",
        "SETTING_MISSING",
      );
    }
  })
  .all("/", methodNotAllowed("POST"));
