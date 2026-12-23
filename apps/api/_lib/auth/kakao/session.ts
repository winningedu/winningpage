// 비밀번호 없이 카카오로 들어온 회원에게 Supabase 세션을 발급한다(plan 11.1).
// admin.generateLink(magiclink) 는 메일을 보내지 않고 hashed_token 만 만든다. 그 값을 요청자 IP 를 Sb-Forwarded-For 로 싣는
// 새 클라이언트(createLoginAuthClient)에서 verifyOtp({ token_hash, type: "email" }) 로 세션으로 바꾼다.
// 캐시된 관리자 클라이언트(supabaseAdmin.ts)에서는 verifyOtp 를 부르지 않는다. 그 클라이언트에 사용자 세션이 남을 수 있다.
// 정지된 회원(banned_until 이 미래), 선생님, 관리자에게는 발급하지 않고 던진다.
// 알려진 부작용: 발급할 때마다 그 회원에게 열려 있던 비밀번호 재설정 링크가 무효가 된다(GoTrue 일회용 토큰은 회원당 하나다).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { kakaoSessionSchema } from "@winning/shared/auth/kakao.js";
import type { z } from "zod";
import { isKakaoExcluded } from "#api/_lib/auth/kakao/links.js";
import { createLoginAuthClient } from "#api/_lib/auth/login.js";

type KakaoSession = z.output<typeof kakaoSessionSchema>;

/** 정지 기한이 아직 지나지 않았는가. 읽을 수 없는 값(정지 없음)은 정지가 아니다. */
function isBanned(bannedUntil: string | undefined): boolean {
  if (!bannedUntil) return false;
  const until = Date.parse(bannedUntil);
  return Number.isFinite(until) && until > Date.now();
}

/** 실패와 거절은 던진다. 메시지에는 단계와 오류 코드만 싣는다(이메일, 토큰은 싣지 않는다). */
export async function issueSession(
  admin: SupabaseClient,
  userId: string,
  ip: string,
): Promise<KakaoSession> {
  const { data: found, error: findError } =
    await admin.auth.admin.getUserById(userId);
  const email = found?.user?.email;
  if (findError || !email) {
    throw new Error(
      `kakao session: user not found (${findError?.status ?? "no email"})`,
    );
  }
  if (isBanned(found.user.banned_until)) {
    throw new Error("kakao session: user banned");
  }
  if (await isKakaoExcluded(admin, userId)) {
    throw new Error("kakao session: not a kakao target");
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    throw new Error(
      `kakao session: generateLink failed (${linkError?.code ?? "no token"})`,
    );
  }

  const { data: verified, error: verifyError } = await createLoginAuthClient(
    ip,
  ).auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  const session = verified?.session;
  if (verifyError || !session || session.expires_at === undefined) {
    throw new Error(
      `kakao session: verifyOtp failed (${verifyError?.code ?? "no session"})`,
    );
  }
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
  };
}
