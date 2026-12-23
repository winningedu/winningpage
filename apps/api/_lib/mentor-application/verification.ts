// 멘토 지원서의 휴대폰 인증 확인. 업로드 주소 발급은 확인만 하고, 제출만 인증을 소비한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { MENTOR_APPLY_ERROR } from "@winning/shared/apply/mentor-apply.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

// 인증 목적. send-phone-code.js:36 ALLOWED_PURPOSES 와 같은 값이어야 한다.
// 이 값으로 걸러야 회원가입용으로 받은 인증 레코드를 지원서 제출에 돌려쓰지 못한다.
export const PHONE_PURPOSE = "mentor_apply";

// 인증 완료 후 제출까지 허용하는 시간. **명세에 수치가 없어 잡은 값이다.**
// 폼이 길어(30개 필드) 인증을 먼저 하고 한참 뒤 제출하는 흐름이 정상이라 3분(코드
// TTL)보다 훨씬 길게 잡았다. 너무 길면 인증 직후 자리를 뜬 사이 남이 제출하는 창이
// 넓어지므로 30분에서 시작한다. apps/api/_routes/apply/mentor-apply-upload-url.ts 의 업로드 URL 발급도
// findValidPhoneVerification 을 통해 같은 TTL 을 쓴다, 별도로 맞출 필요가 없다.
const VERIFIED_TTL_SECONDS = 30 * 60;

const notVerified = () =>
  new ProblemError(
    403,
    "휴대폰 본인인증을 다시 진행해 주세요.",
    MENTOR_APPLY_ERROR.PHONE_NOT_VERIFIED,
  );

/**
 * 유효한(= 소비되지 않았고 TTL 내인) 휴대폰 인증 레코드를 찾는다. **소비하지
 * 않는다**, apps/api/_routes/apply/mentor-apply-upload-url.ts 가 이 함수를 그대로 가져다 쓴다.
 * upload-url 발급은 인증 여부만 확인하면 되고, 여기서 consumed_at 을 찍으면
 * 실제 제출(mentor-apply.js) 전에 인증이 소비돼 버려 정상 흐름이 막힌다
 * (team-lead 지시: "여기서 consumed_at 을 찍지는 마라").
 */
export async function findValidPhoneVerification(
  supabase: SupabaseClient,
  phone: string,
): Promise<{ id: string; verified_at: string }> {
  const { data: row, error: selectError } = await supabase
    .from("phone_verifications")
    .select("id, verified_at")
    .eq("phone", phone)
    .eq("purpose", PHONE_PURPOSE)
    .is("consumed_at", null)
    .not("verified_at", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (selectError) throw selectError;
  if (!row) throw notVerified();

  const verifiedAgo = (Date.now() - new Date(row.verified_at).getTime()) / 1000;

  if (verifiedAgo > VERIFIED_TTL_SECONDS) {
    throw new ProblemError(
      403,
      "본인인증 후 시간이 오래 지났습니다. 인증을 다시 진행해 주세요.",
      MENTOR_APPLY_ERROR.PHONE_VERIFICATION_EXPIRED,
    );
  }

  return row;
}

/**
 * 휴대폰 인증 레코드를 찾아 **그 자리에서 소비한다.**
 *
 * 조회와 소비를 붙여둔 이유, update 의 `.is('consumed_at', null)` 조건이 곧
 * 동시성 잠금이다. 같은 인증으로 두 요청이 동시에 들어오면 한쪽만 1행을 갱신하고
 * 다른 쪽은 0행이 되어 거절된다. 조회만 하고 나중에 소비하면 그 사이가 열려 있다.
 *
 * 소비를 insert **이전에** 하는 것은 의도된 트레이드오프다. 뒤에서 객체 검증이나
 * insert 가 실패하면 사용자는 인증을 다시 받아야 하지만(쿨타임 60초), 반대로
 * 하면 중복 제출을 막을 방법이 없다. 지원서가 두 벌 쌓이는 쪽이 더 나쁘다.
 *
 * 핸들러에서 이 함수는 **Storage 객체 재검증(verifyUploadedProof)보다 먼저**
 * 호출된다. phoneCode.js 의 발송 rate limit(전화번호, IP, 전역 3중)을 거쳐야만
 * verified_at 이 채워지므로, 이 함수를 통과시키는 것 자체가 "인증 없는 Storage
 * 조회 시도"를 막는 방어선이다.
 */
export async function consumePhoneVerification(
  supabase: SupabaseClient,
  phone: string,
): Promise<string> {
  const found = await findValidPhoneVerification(supabase, phone);

  const { data: consumed, error: consumeError } = await supabase
    .from("phone_verifications")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", found.id)
    .is("consumed_at", null)
    .select("id");

  if (consumeError) throw consumeError;
  if (!consumed || consumed.length === 0) throw notVerified();

  return found.verified_at;
}
