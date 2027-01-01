// 작업자는 회원 계정이 없는 uwellnow 직원이다. DB 쓰기의 행위자는 비우고, 누가 실행했는지는 시작 기록에만 남긴다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isUwellnowEmail,
  UWELLNOW_LOGIN_ID,
} from "@winning/api/_lib/accessLog/uwellnow.js";
import type { Actor } from "@winning/api/_lib/issued-account/types.js";
import { query } from "./db.js";
import { CliError } from "./errors.js";

export const UWELLNOW_ACTOR = { userId: null, ip: null } satisfies Actor;

interface Start {
  action: "account_issue" | "account_reissue";
  people: number;
  reason: string;
  operator: string;
  /** 이어서 쓸 발급 파일 이름. */
  run: string;
}

/** 오류 문구에는 이메일을 넣지 않는다. */
export function checkOperator(email: string): void {
  if (!isUwellnowEmail(email)) throw new CliError("OPERATOR_NOT_UWELLNOW");
}

/** 첫 파일과 첫 쓰기보다 먼저 남긴다. 넣지 못하면 던진다. */
export async function writeStartRow(
  admin: SupabaseClient,
  { action, people, reason, operator, run }: Start,
): Promise<void> {
  await query(
    admin.from("admin_access_logs").insert({
      actor_kind: "hq",
      actor_login_id: UWELLNOW_LOGIN_ID,
      resource_key: "issuedAccounts",
      action,
      row_count: people,
      reason,
      meta: { operator, run },
    }),
  );
}
