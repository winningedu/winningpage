// DB 함수와 표는 어느 길로 들어왔는지 보지 않으므로 본사 쓰기 라우트가 대행을 막는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { resolveConsoleActor } from "#api/_lib/console/actor.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

/** 콘솔 대행 중인 본사 관리자는 읽기만 한다. */
export async function assertNotProxy(
  db: SupabaseClient,
  userId: string,
): Promise<void> {
  const actor = await resolveConsoleActor(db, userId);
  if (actor?.kind === "hq_proxy") {
    throw new ProblemError(
      403,
      "콘솔 대행 중에는 바꿀 수 없습니다. 대행을 끝낸 뒤 다시 시도해 주십시오.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
}
