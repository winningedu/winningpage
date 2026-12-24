// POST /api/delete-account
//
// 응답(problem, 계약은 packages/shared/account/delete-account.ts)
//   200 { mode }                    deleted 또는 anonymized
//   401 not_authenticated           토큰 없음(로그인이 필요합니다) 또는 무효(로그인이 만료되었습니다)
//   409 admin_account               admin_members 상태가 active 나 invited 인 관리자(정지 뒤에 탈퇴한다)
//   500 unknown                     fn_delete_account, 학적 정리, auth 처리 실패
//
// 마이페이지 "회원탈퇴"(WithdrawModal 2단계 재확인 이후) 최종 처리(QA #2).
//
// 왜 서버 API인가
//   실제 데이터 삭제와 auth 계정 삭제는 profiles RLS(본인 행 CRUD)로는 낼 수
//   없는 권한(다른 테이블 전삭제, auth.admin.deleteUser/updateUserById)이
//   필요하다, change-phone.ts와 같은 이유로 service_role 라우트가 필요하다.
//
// 신뢰 경계
//   본인 확인은 세션 토큰(Authorization) 하나다. 토큰에서 얻은 user.id 만
//   삭제 대상으로 쓴다, 요청 바디로 대상 id를 받지 않는다(다른 계정을
//   지정해 지우는 경로를 원천 차단).
//
// 순서(트랜잭션 불가한 다단계라 재시도 가능하게 auth 삭제를 마지막에 둔다)
//   1) fn_delete_account(RPC, service_role 전용), 사용자 소유 데이터 정리 +
//      orders/refund_requests/coupon_redemptions 참조 여부에 따라 profiles
//      전삭제('deleted') 또는 개인식별 필드 익명화('anonymized')만 수행.
//      (판단 근거는 supabase/migrations/20260822000005_fn_delete_account.sql
//      상단 주석, 전자상거래법 5년 보존 대상은 FK가 NOT NULL+RESTRICT라
//      물리 삭제도 NULL 대입도 불가능해 익명화가 유일한 선택지다.)
//      프리미엄 자료 파일은 RPC 전에 경로를 읽고 성공한 뒤 저장소에서 지운다(실패는 로그만).
//   2) 카카오 연결이 있으면 연결 행을 지우고 카카오 쪽 연결도 끊는다(실패는 로그만, 탈퇴는 계속한다).
//   3) mode==='deleted' 면 auth.admin.deleteUser 로 auth.users 까지 지운다
//      (profiles_id_fkey ON DELETE CASCADE라 이미 지워진 뒤라도 안전하다).
//      mode==='anonymized' 면 auth 계정은 남기고 updateUserById(ban_duration)
//      로 로그인만 영구 차단한다, 이 경우는 auth.admin.deleteUser 를 부르면
//      orders/refund_requests RESTRICT 위반으로 반드시 실패한다.
//
// 1)이 성공한 뒤 2)가 실패해도(네트워크 등) 데이터는 이미 정리돼 있고,
// 이 라우트를 재호출하면 fn_delete_account 는 멱등(이미 지워진/익명화된
// 행에 대해 다시 실행해도 안전)하게 같은 결과를 반환한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DELETE_ACCOUNT_CODE,
  type deleteAccountResponse,
} from "@winning/shared/account/delete-account.js";
import { PREMIUM_MATERIALS_BUCKET } from "@winning/shared/premium/materials.js";
import type { z } from "zod";
import { auditKakaoLink } from "#api/_lib/auth/kakao/audit.js";
import { unlinkKakaoUserBestEffort } from "#api/_lib/auth/kakao/client.js";
import {
  deleteLinkByUser,
  findKakaoIdByUser,
} from "#api/_lib/auth/kakao/links.js";
import { retryOnDeadlock } from "#api/_lib/db/retryOnDeadlock.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { getBearerToken } from "#api/_lib/serviceAccess.js";

// auth 계정을 남기고 로그인만 막을 때 쓰는 사실상 영구 차단 기간(약 100년).
// supabase-js 의 ban_duration 은 "none"(해제) 또는 "<n>h" 형태의 문자열만
// 받고 진짜 영구값은 없다. 100년을 영구로 취급한다(업계 관행).
const PERMANENT_BAN_DURATION = "876000h";

// 익명화 탈퇴 시 auth.users.email 을 덮어쓸 무의미 주소. 원래 이메일을
// 지워야 개인정보가 파기되고, 같은 이메일의 재가입도 다시 열린다.
export function buildAnonymizedEmail(userId: string) {
  return `deleted-${userId}@removed.invalid`;
}

const RETRY_MESSAGE = "탈퇴 처리 중 오류가 발생했습니다. 다시 시도해 주세요.";

// 카카오 로그인 결정 21. 연결 행을 지우고 카카오 쪽 연결도 끊는다. 카카오 때문에 탈퇴를 실패시키지 않고 알림톡은 보내지 않는다.
async function unlinkKakaoOnWithdraw(
  db: SupabaseClient,
  userId: string,
): Promise<void> {
  try {
    const kakaoId = await findKakaoIdByUser(db, userId);
    if (kakaoId === null) return;
    await deleteLinkByUser(db, userId);
    const kakaoSide = await unlinkKakaoUserBestEffort(
      kakaoId,
      "[delete-account]",
    );
    auditKakaoLink({
      event: "unlink",
      source: "withdraw",
      userId,
      kakaoId,
      outcome: kakaoSide ? "unlinked" : "unlinked_local_only",
    });
  } catch (error) {
    console.error(
      `[delete-account] kakao link cleanup failed user=${userId}`,
      error instanceof Error ? error.message : "unknown",
    );
  }
}

// 자료 행은 이미 지워져 다시 불러도 경로를 알 수 없다. 실패해도 탈퇴는 계속하고, 손으로 지울 수 있게 경로를 남긴다.
async function removeMaterialFiles(
  db: SupabaseClient,
  userId: string,
  paths: string[],
): Promise<void> {
  // 버킷이 아직 없는 환경에는 자료 행도 없다.
  if (paths.length === 0) return;
  const { error } = await db.storage
    .from(PREMIUM_MATERIALS_BUCKET)
    .remove(paths);
  if (error) {
    console.error(
      `[delete-account] premium material removal failed user=${userId}`,
      paths,
      error.message,
    );
  }
}

// 이 라우트도 "로그인이 필요합니다."/"로그인이 만료되었습니다..." 두 문구를 구분하므로(api/docs/batch-3-issues.md)
// publicRoute 로 두고 토큰은 핸들러에서 읽는다.
const guard = publicRoute({
  unhandledMessage: "탈퇴 처리 중 오류가 발생했습니다.",
  logLabel: "delete-account",
});

export const deleteAccount = publicFactory
  .createApp()
  .post("/", guard, async (c) => {
    const token = getBearerToken({ headers: nodeHeaders(c) });
    if (!token) {
      throw new ProblemError(
        401,
        "로그인이 필요합니다.",
        DELETE_ACCOUNT_CODE.NOT_AUTHENTICATED,
      );
    }

    const supabaseAdmin = c.var.supabaseAdmin();
    const { data: userData, error: userError } =
      await supabaseAdmin.auth.getUser(token);
    const userId = userData?.user?.id ?? null;
    if (userError || !userId) {
      throw new ProblemError(
        401,
        "로그인이 만료되었습니다. 다시 로그인해 주세요.",
        DELETE_ACCOUNT_CODE.NOT_AUTHENTICATED,
      );
    }

    // 탈퇴하면 admin_members 가 기록 없이 지워지거나 로그인이 막힌다. 정지는 직원 화면에서 기록이 남는다.
    const { data: adminMember, error: adminError } = await supabaseAdmin
      .from("admin_members")
      .select("status")
      .eq("profile_id", userId)
      .maybeSingle();
    if (adminError) {
      console.error("[delete-account] admin_members 조회 실패:", adminError);
      throw new ProblemError(
        500,
        "탈퇴 처리 중 오류가 발생했습니다.",
        DELETE_ACCOUNT_CODE.UNKNOWN,
      );
    }
    if (adminMember?.status === "active" || adminMember?.status === "invited") {
      throw new ProblemError(
        409,
        "관리자 계정은 탈퇴 전에 최고 관리자에게 정지를 요청해 주세요.",
        DELETE_ACCOUNT_CODE.ADMIN_ACCOUNT,
      );
    }

    // fn_delete_account 가 자료 행을 지우므로 파일 경로는 먼저 읽어 둔다.
    const { data: materials, error: materialsError } = await supabaseAdmin
      .from("premium_materials")
      .select("storage_path")
      .eq("student_id", userId);
    if (materialsError) {
      console.error(
        "[delete-account] premium_materials 조회 실패:",
        materialsError,
      );
      throw new ProblemError(500, RETRY_MESSAGE, DELETE_ACCOUNT_CODE.UNKNOWN);
    }

    const { data: rpcMode, error: rpcError } = await retryOnDeadlock(() =>
      supabaseAdmin.rpc("fn_delete_account", { p_user_id: userId }),
    );

    if (rpcError) {
      console.error("[delete-account] fn_delete_account 실패:", rpcError);
      throw new ProblemError(
        500,
        "탈퇴 처리 중 오류가 발생했습니다.",
        DELETE_ACCOUNT_CODE.UNKNOWN,
      );
    }

    await removeMaterialFiles(
      supabaseAdmin,
      userId,
      (materials ?? []).map((row) => row.storage_path as string),
    );

    // deleted 가 아니면 모두 익명화 경로다(옛 코드와 같다).
    const mode = rpcMode === "deleted" ? "deleted" : "anonymized";

    // 익명화로 profiles 행이 남으면 학적과 교사 화면 기록(메모, 특이학생, 상담 상태)도 남는다(사 #112).
    // 지우는 탈퇴는 profiles 외래키 cascade 가 학적을 같이 지운다. 재호출해도 같은 결과다.
    if (mode === "anonymized") {
      for (const table of [
        "student_enrollments",
        "enrollment_changes",
        "teacher_memos",
        "student_flags",
        "counsel_statuses",
      ]) {
        const { error: enrollmentError } = await supabaseAdmin
          .from(table)
          .delete()
          .eq("student_id", userId);
        if (enrollmentError) {
          console.error(
            `[delete-account] ${table} 정리 실패:`,
            enrollmentError,
          );
          throw new ProblemError(
            500,
            RETRY_MESSAGE,
            DELETE_ACCOUNT_CODE.UNKNOWN,
          );
        }
      }
    }

    await unlinkKakaoOnWithdraw(supabaseAdmin, userId);

    if (mode === "deleted") {
      const { error: authDeleteError } =
        await supabaseAdmin.auth.admin.deleteUser(userId);
      if (authDeleteError) {
        console.error(
          "[delete-account] auth.admin.deleteUser 실패(데이터는 이미 삭제됨, 재시도 가능):",
          authDeleteError,
        );
        throw new ProblemError(500, RETRY_MESSAGE, DELETE_ACCOUNT_CODE.UNKNOWN);
      }
    } else {
      // anonymized, orders/refund_requests 등 보존 대상이 있어 계정을 물리
      // 삭제할 수 없다. 로그인을 영구 차단하고, auth.users 에 남는 개인
      // 식별자(email,metadata의 이름 등)도 함께 파기한다(실동작 QA
      // 2026-08-23 발견, profiles 만 비우면 auth 쪽에 이메일이 잔존하고,
      // 그 이메일로는 재가입이 영구히 막혀 완전삭제 경로와 비대칭이었다).
      // 거래 기록의 당사자 식별은 법령 보관 대상인 orders.customer_email 이
      // 담당하므로 auth 쪽은 지워도 된다. 대체 주소는 예약 TLD(.invalid)라
      // 실제 수신자와 충돌하지 않고, uuid 를 붙여 계정끼리도 충돌하지 않는다.
      //
      // user_metadata 는 GoTrue 가 **merge** 하므로 {} 는 아무것도 지우지
      // 않는다(로컬 실측 2026-08-23, 이름이 그대로 남았다). 현재 키를 읽어
      // 전부 null 로 덮어야 실제로 파기된다(merge 에서 null 은 키 삭제).
      const { data: currentUser } =
        await supabaseAdmin.auth.admin.getUserById(userId);
      const clearedMetadata = Object.fromEntries(
        Object.keys(currentUser?.user?.user_metadata ?? {}).map((key) => [
          key,
          null,
        ]),
      );
      const { error: banError } = await supabaseAdmin.auth.admin.updateUserById(
        userId,
        {
          ban_duration: PERMANENT_BAN_DURATION,
          email: buildAnonymizedEmail(userId),
          user_metadata: clearedMetadata,
        },
      );
      if (banError) {
        console.error(
          "[delete-account] auth.admin.updateUserById(ban) 실패(데이터는 이미 익명화됨, 재시도 가능):",
          banError,
        );
        throw new ProblemError(500, RETRY_MESSAGE, DELETE_ACCOUNT_CODE.UNKNOWN);
      }
    }

    return c.json({ mode } satisfies z.output<typeof deleteAccountResponse>);
  })
  .all("/", methodNotAllowed("POST"));
