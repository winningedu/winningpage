// 서버측 관리자 판정 — SQL `public.is_admin()`의 JS 미러.
//
// 왜 미러가 필요한가
//   api/ 라우트는 `createSupabaseAdmin()`(service_role)로 붙는데, service_role은
//   **RLS를 통째로 우회한다.** 즉 `is_admin()`을 술어로 쓰는 RLS 정책이
//   (예: sql/53_performance.sql의 winning_assessment_knowledge_items 정책)
//   서버 경로에서는 아무것도 막아주지 않는다. 그래서 "누가 무엇을 할 수
//   있는지"는 라우트가 직접 검사해야 한다(apps/api/_lib/supabaseAdmin.js 상단 주석).
//
// 무엇을 미러하는가 — sql/00_base_schema.sql:1273-1286
//   create function public.is_admin() returns boolean
//     select exists (select 1 from public.profiles
//                     where id = auth.uid() and role = 'admin');
//   판정 축은 **uid 단일**, 허용 role은 **'admin' 단독**이다. 아래 구현은
//   `auth.uid()` 자리에 `supabaseAdmin.auth.getUser(token)`으로 검증한 uid를
//   넣은 것 외에는 같은 술어다.
//
// ⚠️ `is_winning_admin()`(:1338-1353)이 아니다. 그쪽은 uid 외에 JWT의 email
//   문자열로도 profiles 행을 찾고(`profiles.email`에 UNIQUE가 없어 동일 이메일
//   행이 둘 이상이면 다른 계정이 admin 행에 매칭될 수 있다) role 집합도 4개로
//   넓다(단 `profiles_role_check`가 값을 'user'/'admin' 둘로 제한하므로 확장분은
//   이 DB에서 사문이다). 지식베이스는 유료 상품의 원천 자산이라 판정 축을 넓힐
//   이유가 없어 좁은 쪽인 `is_admin()`으로 잠근다.
//   (근거: docs/수행평가-상세-명세.md §8.7, sql/53_performance.sql (1-a))
//
// ⚠️ 여기서 `is_active`는 보지 않는다. `is_admin()`이 보지 않기 때문이다.
//   DB 판정과 서버 판정이 어긋나면 "어드민 화면에서는 되는데 API는 막힌다"
//   (혹은 그 반대)가 되므로, 조건을 임의로 더하지 않는다. 비활성 관리자까지
//   막으려면 SQL 함수와 이 파일을 **같이** 고쳐야 한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  isQaAccount,
  isReadMethod,
  QA_ACCOUNT_MESSAGE,
  QA_ACCOUNT_READ_ONLY_CODE,
  QaBlockedError,
} from "#api/_lib/qaAccount.js";
import { getBearerToken } from "#api/_lib/serviceAccess.js";

export { getBearerToken };

/** resolveAdmin 단계별 걸린 시간(ms). 돈 단계만 채운다. 로그용이라 판정에는 쓰지 않는다. */
export interface AdminAuthTimings {
  getUser?: number;
  role?: number;
  qa?: number;
}

export type AdminResolution =
  | { ok: true; userId: string; email: string | null }
  | { ok: false; status: number; detail: string; code?: string };

/** resolveAdmin 계열 실패의 problem code. 판정은 code 없이 status 와 detail 만 주므로 problem 응답에서만 채운다. 500 은 code 없이 INTERNAL_ERROR 가 된다. */
export function adminProblemCode(status: number): string | undefined {
  if (status === 401) return PROBLEM_CODE.UNAUTHENTICATED;
  if (status === 403) return PROBLEM_CODE.FORBIDDEN;
  return undefined;
}

/** is_admin() 의 술어: profiles 행의 role 이 'admin' 하나. 조건을 더하지 않는다(파일 머리 주석). */
function isAdminProfile(profile: { role?: unknown } | null): boolean {
  return !!profile && String(profile.role || "") === "admin";
}

/**
 * 브라우저 쓰기를 옮긴 사용자 라우트용. 옛 경로에서 DB 트리거 fn_block_qa_admin_write(WC104)가 하던 차단을 서비스 역할 경로에 다시 건다:
 * QA 계정(isQaAccount, app_settings 스위치가 꺼져 있으면 DB 함수가 false)이면서 관리자면 403 QA_ACCOUNT_READ_ONLY.
 * 관리자 판정은 트리거와 같다: is_admin()(resolveAdmin 과 같은 술어) 또는 fn_is_active_admin(활성 admin_members 행).
 * 인증 뒤, 쓰기 전에 부른다.
 */
export async function assertNotQaAdminWrite(
  supabaseAdmin: SupabaseClient,
  userId: string,
): Promise<void> {
  if (!(await isQaAccount(supabaseAdmin, userId))) return;
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (isAdminProfile(data)) throw new QaBlockedError(QA_ACCOUNT_READ_ONLY_CODE);
  const { data: activeAdmin, error: activeError } = await supabaseAdmin.rpc(
    "fn_is_active_admin",
    { p_profile_id: userId },
  );
  if (activeError) throw activeError;
  if (activeAdmin === true) {
    throw new QaBlockedError(QA_ACCOUNT_READ_ONLY_CODE);
  }
}

// QA 본사 관리자는 읽기만 된다. 관리자임이 확인된 뒤에만 부르므로 여기서 QA 이면 곧 QA 관리자다.
async function rejectQaWrite(
  supabaseAdmin: SupabaseClient,
  userId: string,
  method: string | undefined,
  timings?: AdminAuthTimings,
): Promise<AdminResolution | null> {
  if (isReadMethod(method)) return null;
  const qaStart = performance.now();
  const isQa = await isQaAccount(supabaseAdmin, userId);
  if (timings) timings.qa = performance.now() - qaStart;
  if (!isQa) return null;
  return {
    ok: false,
    status: 403,
    code: QA_ACCOUNT_READ_ONLY_CODE,
    detail: QA_ACCOUNT_MESSAGE,
  };
}

/**
 * Authorization: Bearer <supabase access token> → 관리자 판정.
 *
 * 토큰 확인 뒤 역할 조회와 QA 쓰기 확인을 함께 시작하고, 결과는 역할, QA 순으로 본다(역할 실패가 늘 먼저다).
 * alongside 는 그 순간 함께 시작할 일(메뉴 권한 조회)을 받는다. 그 결과와 오류는 호출부가 판정 통과 뒤에만 본다.
 *
 * @param supabaseAdmin service_role 클라이언트
 * @returns 호출부는 실패 시 `status`/`detail`을 그대로 응답에 실으면 된다.
 */
export async function resolveAdmin(
  supabaseAdmin: SupabaseClient,
  req: { headers: Record<string, string>; method?: string | undefined },
  timings?: AdminAuthTimings,
  alongside?: (userId: string) => void,
): Promise<AdminResolution> {
  const token = getBearerToken(req);

  if (!token) {
    return { ok: false, status: 401, detail: "로그인이 필요합니다." };
  }

  const getUserStart = performance.now();
  const { data: userData, error: userError } =
    await supabaseAdmin.auth.getUser(token);
  if (timings) timings.getUser = performance.now() - getUserStart;

  if (userError || !userData?.user?.id) {
    return { ok: false, status: 401, detail: "로그인이 필요합니다." };
  }

  const userId = userData.user.id;
  const email = userData.user.email ?? null;

  alongside?.(userId);
  const roleStart = performance.now();
  const rolePromise = Promise.resolve(
    supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle(),
  ).finally(() => {
    if (timings) timings.role = performance.now() - roleStart;
  });
  // 역할 판정이 실패하면 QA 결과는 버린다. 그동안 난 오류가 처리되지 않은 거부로 남지 않게 붙여 둔다.
  const qaPromise = rejectQaWrite(supabaseAdmin, userId, req.method, timings);
  qaPromise.catch(() => {});
  const { data: profile, error: profileError } = await rolePromise;

  // 조회 자체가 실패한 것을 "권한 없음"으로 뭉개면 원인이 안 보인다.
  // 권한 거부(403)와 서버 오류(500)를 구분해서 돌려준다.
  if (profileError) {
    return {
      ok: false,
      status: 500,
      detail: "관리자 권한 확인에 실패했습니다.",
    };
  }

  if (!isAdminProfile(profile)) {
    return { ok: false, status: 403, detail: "관리자 권한이 필요합니다." };
  }

  return (await qaPromise) ?? { ok: true, userId, email };
}

// 목표관리(goal) 도메인 어드민 판정. SQL `public.is_winning_admin()`의 JS 미러.
//
// 왜 별도 함수인가
//   위 resolveAdmin()은 `is_admin()`(uid 단일, role='admin' 단독)을 미러한다.
//   그런데 goal_students의 기존 RLS 정책(`goal_students_admin_select`,
//   sql/55_goal_management.sql)은 `is_winning_admin()`을 쓴다. uid로 profiles 행을
//   찾고, role in ('admin', 'admin_basic', 'admin_manager', 'admin_master') 4종을
//   허용한다. 목표관리 도메인 라우트(예:
//   apps/api/_routes/goal/admin/reset-student.js)가 이 판정 기준과 다르면 "어드민 화면에서는
//   되는데 API는 막힌다"가 생기므로, 여기서는 반드시 `is_winning_admin()`을
//   그대로 미러한다(resolveAdmin은 건드리지 않는다. 다른 곳에서 이미 씀).
//
// 무엇을 미러하는가: supabase/migrations/20261117075023_profile_email_sync_admin_id_only.sql
//   create function public.is_winning_admin() returns boolean
//     select exists (select 1 from public.profiles
//                     where profiles.id = auth.uid()
//                       and profiles.role in ('admin', 'admin_basic', 'admin_manager', 'admin_master'));
//
/**
 * Authorization: Bearer <supabase access token> → 목표관리 어드민 판정.
 *
 * @param supabaseAdmin service_role 클라이언트
 * @returns 호출부는 실패 시 `status`/`detail`을 그대로 응답에 실으면 된다.
 */
export async function resolveWinningAdmin(
  supabaseAdmin: SupabaseClient,
  req: { headers: Record<string, string>; method?: string | undefined },
): Promise<AdminResolution> {
  const token = getBearerToken(req);

  if (!token) {
    return { ok: false, status: 401, detail: "로그인이 필요합니다." };
  }

  const { data: userData, error: userError } =
    await supabaseAdmin.auth.getUser(token);

  if (userError || !userData?.user?.id) {
    return { ok: false, status: 401, detail: "로그인이 필요합니다." };
  }

  const userId = userData.user.id;
  const email = userData.user.email ?? null;

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (profileError) {
    return {
      ok: false,
      status: 500,
      detail: "관리자 권한 확인에 실패했습니다.",
    };
  }

  const ALLOWED_ROLES = new Set([
    "admin",
    "admin_basic",
    "admin_manager",
    "admin_master",
  ]);
  const isAdmin = ALLOWED_ROLES.has(String(profile?.role || ""));

  if (!isAdmin) {
    return { ok: false, status: 403, detail: "관리자 권한이 필요합니다." };
  }

  return (
    (await rejectQaWrite(supabaseAdmin, userId, req.method)) ?? {
      ok: true,
      userId,
      email,
    }
  );
}
