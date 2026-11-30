// 교사 관리 라우트(상태, 이름, 삭제, 담당 학급)가 함께 쓰는 범위 확인과 Auth 동기화.
// DB 가 기준이고 Auth 는 커밋 뒤에 따라간다. Auth 호출이 실패해도 DB 는 되돌리지 않으며, 같은 요청을 다시 보내 마무리한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelResponse } from "@vercel/node";
import { TEACHER_ERROR } from "../../../shared/console/contract.js";
import { ProblemError } from "../hono/problem.js";
import { sendError } from "../httpResponse.js";
import type { AlimtalkSendOutcome } from "../messaging/alimtalkSend.js";
import { type ConsoleAuditCtx, writeConsoleAuditLog } from "./audit.js";
import {
  generateTempPassword,
  hashTempPassword,
  RpcError,
  readIssueDedupeKey,
  sendTeacherAccountNotice,
  sendTeacherDbError,
  TEACHERS_RESOURCE_KEY,
  teacherDbProblem,
} from "./teacherAccounts.js";

export type ReissueResult =
  | {
      status:
        | "not_found"
        | "no_account"
        | "password_set"
        | "send_not_failed"
        | "busy";
    }
  | { status: "reissued"; tempPassword: string; send: AlimtalkSendOutcome };

export interface ScopedTeacher {
  id: string;
  profileId: string | null;
  deleted: boolean;
}

/**
 * 모든 id 가 이 기관의 교사일 때만 돌려준다. 하나라도 없거나 다른 기관이면 null 이라
 * 호출부가 404 로 존재 여부를 숨긴다. 삭제된 교사는 allowDeleted 일 때만 인정한다(삭제 재시도).
 */
export async function loadTeachersInScope(
  admin: SupabaseClient,
  tenantId: string,
  ids: string[],
  options: { allowDeleted?: boolean } = {},
): Promise<ScopedTeacher[] | null> {
  const { data, error } = await admin
    .from("teachers")
    .select("id, tenant_id, profile_id, deleted_at")
    .in("id", ids);
  if (error) throw new RpcError("teacher read", error.code);

  const rows = (data ?? []) as {
    id: string;
    tenant_id: string;
    profile_id: string | null;
    deleted_at: string | null;
  }[];
  const found = new Map(rows.map((row) => [row.id, row]));
  const scoped: ScopedTeacher[] = [];
  for (const id of ids) {
    const row = found.get(id);
    if (!row || row.tenant_id !== tenantId) return null;
    if (row.deleted_at && !options.allowDeleted) return null;
    scoped.push({
      id,
      profileId: row.profile_id,
      deleted: row.deleted_at !== null,
    });
  }
  return scoped;
}

// 약 100년. Supabase 문서의 영구 정지 예시와 같다.
const BAN_DURATION = "876000h";

/** Auth 사용자를 정지하거나(inactive) 해제한다(active). 실패하면 예외. */
export async function setAuthBan(
  admin: SupabaseClient,
  profileId: string,
  status: "active" | "inactive",
): Promise<void> {
  const { error } = await admin.auth.admin.updateUserById(profileId, {
    ban_duration: status === "inactive" ? BAN_DURATION : "none",
  });
  if (error) throw new AuthSyncError("ban");
}

/** Auth 사용자를 지운다. 이미 없으면(재시도) 성공으로 본다. 실패하면 예외. */
export async function deleteAuthUser(
  admin: SupabaseClient,
  profileId: string,
): Promise<void> {
  const { error } = await admin.auth.admin.deleteUser(profileId);
  if (error && error.code !== "user_not_found") {
    throw new AuthSyncError("delete");
  }
}

/** DB 는 이미 커밋됐지만 Auth 쪽 반영이 끝나지 않았다. 같은 요청을 다시 보내면 마무리된다. */
export class AuthSyncError extends Error {
  constructor(operation: string) {
    super(`auth ${operation} sync failed`);
  }
}

const AUTH_SYNC_FAILED_MESSAGE =
  "변경은 저장됐지만 로그인 계정 반영을 마치지 못했습니다. 같은 요청을 다시 보내 주세요.";

/** 요청 내용이 규칙에 맞지 않을 때 던지는 400 BAD_REQUEST. 문구는 화면이 그대로 보인다. */
export const badRequest = (message: string) =>
  new ProblemError(400, message, TEACHER_ERROR.BAD_REQUEST);

/** 교사 관리 라우트의 예상된 실패(DB 규칙 위반, Auth 동기화 실패)면 그 응답을 담은 ProblemError, 그 밖의 에러는 undefined(Hono 라우트는 받아서 던진다). */
export function teacherProblem(error: unknown): ProblemError | undefined {
  if (error instanceof AuthSyncError) {
    return new ProblemError(502, AUTH_SYNC_FAILED_MESSAGE, "AUTH_SYNC_FAILED");
  }
  return teacherDbProblem(error);
}

/** 교사 관리 라우트의 예상된 실패(DB 규칙 위반, Auth 동기화 실패)를 응답으로 바꾼다. 그 밖의 에러는 false. */
export function sendTeacherError(res: VercelResponse, error: unknown): boolean {
  if (error instanceof AuthSyncError) {
    sendError(res, "coded", 502, AUTH_SYNC_FAILED_MESSAGE, "AUTH_SYNC_FAILED");
    return true;
  }
  return sendTeacherDbError(res, error);
}

// 교사 계정 알림톡 발송을 연결했는지(개발팀 결정 16). 연결하기 전에는 발송 기록이 없으므로 비밀번호를
// 아직 정하지 않은 교사면 재발송을 허용하고, 연결한 뒤에는 마지막 발송이 실패이거나 발송 기록이 없을 때 허용한다.
// 발급과 재발급 뒤 계정 안내(sendTeacherAccountNotice)를 보내므로 연결된 상태다.
const ISSUE_SEND_LOG_WIRED = true;

/**
 * 비밀번호 설정 전 계정의 임시 비밀번호를 다시 만든다(사 #148, 결정 16). 알림톡 발송을 연결하기 전에는
 * 비밀번호 미설정이면 허용하고, 연결한 뒤에는 마지막 발송이 실패했거나 발송 기록이 없을 때 허용한다.
 * 기록이 없는 경우는 연결 전에 발급한 계정과 기록을 남기기 전에 실패한 발송이다(2026-11-27 결정).
 * 한 요청만 들어오도록 fn_teacher_reissue_claim 을 먼저 잡고 마지막에 놓는다(다른 요청은 busy).
 * 순서: 새 해시 저장(DB) -> 감사 로그 -> Auth 비밀번호 교체. Auth 가 바뀌기 전까지 옛 임시 비밀번호가 남으므로
 * 실패(AuthSyncError)하면 같은 요청을 다시 보낸다. 발송 상태는 alimtalk_send_logs 의 열쇠(teacherIssue:교사id:)로 읽는다.
 */
export async function reissueTeacherAccount(
  ctx: ConsoleAuditCtx,
  teacherId: string,
  options: { sendLogWired?: boolean } = {},
): Promise<ReissueResult> {
  const sendLogWired = options.sendLogWired ?? ISSUE_SEND_LOG_WIRED;
  const admin = ctx.supabaseAdmin;
  const { data: teacher, error } = await admin
    .from("teachers")
    .select("tenant_id, login_id, profile_id, password_set_at, deleted_at")
    .eq("id", teacherId)
    .maybeSingle();
  if (error) throw new RpcError("teacher read", error.code);
  if (
    !teacher ||
    teacher.deleted_at ||
    teacher.tenant_id !== ctx.console.tenantId
  ) {
    return { status: "not_found" };
  }
  if (!teacher.profile_id || !teacher.login_id) return { status: "no_account" };
  if (teacher.password_set_at) return { status: "password_set" };

  if (sendLogWired) {
    const { data: logs, error: logError } = await admin
      .from("alimtalk_send_logs")
      .select("status")
      .like("dedupe_key", `teacherIssue:${teacherId}:%`)
      .order("id", { ascending: false })
      .limit(1);
    if (logError) throw new RpcError("alimtalk log read", logError.code);
    const lastStatus = (logs as { status: string }[] | null)?.[0]?.status;
    if (lastStatus !== undefined && lastStatus !== "failed") {
      return { status: "send_not_failed" };
    }
  }

  // 해시 저장(DB)과 Auth 비밀번호 교체 사이에 다른 재발급이 끼지 않게 한 요청만 claim 을 잡는다.
  const { data: claim, error: claimError } = await admin.rpc(
    "fn_teacher_reissue_claim",
    { p_teacher_id: teacherId, p_tenant: ctx.console.tenantId },
  );
  if (claimError)
    throw new RpcError("fn_teacher_reissue_claim", claimError.code);
  if (claim !== "claimed") return { status: "busy" };

  try {
    const tempPassword = generateTempPassword();
    const { error: attachError } = await admin.rpc(
      "fn_teacher_attach_account",
      {
        p_teacher_id: teacherId,
        p_profile_id: teacher.profile_id,
        p_login_id: teacher.login_id,
        p_temp_hash: await hashTempPassword(tempPassword),
      },
    );
    if (attachError)
      throw new RpcError("fn_teacher_attach_account", attachError.code);

    const sendDedupeKey = await readIssueDedupeKey(admin, teacherId);
    await writeConsoleAuditLog(ctx, {
      action: "account_reissue",
      resourceKey: TEACHERS_RESOURCE_KEY,
      targetId: teacherId,
      meta: { loginId: teacher.login_id, sendDedupeKey },
    });

    const { error: authError } = await admin.auth.admin.updateUserById(
      teacher.profile_id,
      { password: tempPassword },
    );
    if (authError) throw new AuthSyncError("password");
    // 새 임시 비밀번호가 Auth 에 들어간 뒤에 보낸다. 실패해도 재발급은 끝난 것이고 결과로만 알린다.
    const send = await sendTeacherAccountNotice(
      admin,
      teacherId,
      tempPassword,
      sendDedupeKey,
    );
    return { status: "reissued", tempPassword, send };
  } finally {
    // 성공이든 실패든 놓는다. 실패하면 같은 요청을 바로 다시 보낼 수 있다(놓지 못해도 2분 뒤 만료).
    const { error: releaseError } = await admin.rpc(
      "fn_teacher_reissue_release",
      { p_teacher_id: teacherId },
    );
    if (releaseError) {
      console.error(
        "[teacherManage] fn_teacher_reissue_release failed",
        releaseError.code,
      );
    }
  }
}
