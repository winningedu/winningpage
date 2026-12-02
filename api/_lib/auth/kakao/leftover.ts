// 카카오 가입이 지울 수 있는 이메일 가입 잔여물인지 DB 함수(fn_kakao_signup_leftover)에 묻는다.
// 관리자 초대 계정처럼 회원 유형 없는 프로필도 check_email_signup_state 는 resumable_* 로 답하므로, 지워도 되는지는 이 판정만 따른다.
// 오류나 모르는 모양은 던진다(지워도 된다고 추측하지 않는다).

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

type SignupLeftover = z.output<typeof leftoverSchema>;

const leftoverSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("none") }),
  z.object({ outcome: z.literal("refused") }),
  z.object({ outcome: z.literal("ok"), user_id: z.string().min(1) }),
]);

/** ok 면 user_id 의 Auth 사용자만 지울 수 있다. refused 는 지우면 안 되는 계정, none 은 Auth 사용자가 없다. */
export async function checkSignupLeftover(
  db: SupabaseClient,
  email: string,
): Promise<SignupLeftover> {
  const { data, error } = await db.rpc("fn_kakao_signup_leftover", {
    p_email: email,
  });
  if (error) throw new Error("fn_kakao_signup_leftover failed");
  const parsed = leftoverSchema.safeParse(data);
  if (!parsed.success) throw new Error("fn_kakao_signup_leftover unreadable");
  return parsed.data;
}
