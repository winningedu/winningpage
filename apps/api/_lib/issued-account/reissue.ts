// 다시 발급. DB 에 새 해시를 넣고(카카오 연결도 지워진다) Auth 비밀번호와 이메일을 되돌려 옛 길을 모두 끊는다.
// 어느 단계에서 실패해도 같은 명령을 다시 돌리면 된다. 발급 행이 없는 아이디는 아무것도 바꾸지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  generateTempPassword,
  syntheticEmail,
} from "#api/_lib/console/teacherAccounts.js";
import {
  newTempSecret,
  randomAuthPassword,
} from "#api/_lib/issued-account/credentials.js";
import type { Actor } from "#api/_lib/issued-account/types.js";

type ReissueOutcome =
  | {
      status: "reissued";
      loginId: string;
      profileId: string;
      tempPassword: string;
      tempExpiresAt: string;
    }
  | { status: "not_issued"; loginId: string }
  | {
      status: "failed";
      loginId: string;
      code: "DB_FAILED" | "AUTH_FAILED" | "PROFILE_EMAIL_FAILED";
    };

export const reissueSchema = z.object({
  loginId: z.string().trim().min(1),
  /** 발급 파일에 먼저 적어 둔 임시 비밀번호. 없으면 만든다. */
  tempPassword: z.string().min(1).optional(),
});

/** 예외도 실패로 돌려준다. */
async function succeeded(
  call: () => PromiseLike<{ error: unknown }>,
): Promise<boolean> {
  try {
    return !(await call()).error;
  } catch {
    return false;
  }
}

export async function reissueAccount(
  admin: SupabaseClient,
  actor: Actor,
  input: z.input<typeof reissueSchema>,
): Promise<ReissueOutcome> {
  const { loginId, tempPassword: given } = reissueSchema.parse(input);
  const tempPassword = given ?? generateTempPassword();
  const { hash, expiresAt } = await newTempSecret(tempPassword);
  const failed = (code: "DB_FAILED" | "AUTH_FAILED" | "PROFILE_EMAIL_FAILED") =>
    ({ status: "failed", loginId, code }) as const;

  let profileId: string;
  try {
    const { data, error } = await admin.rpc("fn_issued_account_reissue", {
      p_actor: actor.userId,
      p_ip: actor.ip,
      p_login_id: loginId,
      p_temp_hash: hash,
      p_temp_expires_at: expiresAt,
    });
    if (error?.code === "P0002") return { status: "not_issued", loginId };
    if (error || typeof data !== "string") return failed("DB_FAILED");
    profileId = data;
  } catch {
    return failed("DB_FAILED");
  }

  const authReset = await succeeded(() =>
    admin.auth.admin.updateUserById(profileId, {
      password: randomAuthPassword(),
      email: syntheticEmail(loginId),
      email_confirm: true,
    }),
  );
  if (!authReset) return failed("AUTH_FAILED");

  // 이메일 동기화 트리거는 합성 주소를 건너뛰어 따로 비운다.
  const cleared = await succeeded(() =>
    admin.from("profiles").update({ email: null }).eq("id", profileId),
  );
  if (!cleared) return failed("PROFILE_EMAIL_FAILED");

  return {
    status: "reissued",
    loginId,
    profileId,
    tempPassword,
    tempExpiresAt: expiresAt,
  };
}
