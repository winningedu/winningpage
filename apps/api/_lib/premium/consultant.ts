// 콘솔 자료함은 담임(컨설턴트)만, 담당 학생에 대해서만 쓴다. DB 함수는 부른 사람의 id 만 보므로 길은 여기서 막는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { loadTenant } from "#api/_lib/console/directory.js";
import type { ConsoleActor } from "#api/_lib/console/types.js";
import { must } from "#api/_lib/db/must.js";
import { notFound, ProblemError } from "#api/_lib/hono/problem.js";

/** 프리미엄 기관의 담임이 아니면 403. 본사 대행은 읽기만 하는 사람이라 거절한다. */
export async function assertConsultant(
  db: SupabaseClient,
  actor: ConsoleActor,
): Promise<void> {
  if (
    actor.kind !== "homeroom" ||
    !(await loadTenant(db, actor.tenantId)).isPremium
  ) {
    throw new ProblemError(
      403,
      "프리미엄 담당 컨설턴트만 사용할 수 있습니다.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
}

/** 담당이 아닌 학생은 없는 것처럼 404. */
export async function assertAssigned(
  db: SupabaseClient,
  userId: string,
  studentId: string,
): Promise<void> {
  const assigned = must(
    await db.rpc("fn_premium_is_assigned", {
      p_consultant: userId,
      p_student: studentId,
    }),
    "premium assignment",
  );
  if (!assigned) throw notFound("학생");
}
