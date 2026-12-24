// 콘솔 자료함은 담임(컨설턴트)만, 담당 학생에 대해서만 쓴다. DB 함수는 부른 사람의 id 만 보므로 길은 여기서 막는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { PremiumAssignedStudentList } from "@winning/shared/premium/materials.js";
import { loadTenant } from "#api/_lib/console/directory.js";
import { loadScopedStudents } from "#api/_lib/console/studentScope.js";
import type { ConsoleActor } from "#api/_lib/console/types.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";
import { must } from "#api/_lib/db/must.js";
import { readPage } from "#api/_lib/db/readPage.js";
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

const STUDENT_LIMIT = 20;

/** 담당 학생(현재 학년도 담당 반)만, 이름으로 DB 에서 찾는다. */
export async function searchAssignedStudents(
  db: SupabaseClient,
  actor: ConsoleActor,
  keyword: string,
): Promise<PremiumAssignedStudentList> {
  const scoped = new Map(
    (await loadScopedStudents(db, actor)).map((s) => [s.studentId, s]),
  );
  if (scoped.size === 0) return { items: [], total: 0 };
  const filter = keywordOr(keyword, { text: ["name"] });
  const { items, total } = await readPage<{ id: string; name: string }>(
    (from, to) => {
      const query = db
        .from("profiles")
        .select("id, name", { count: "exact" })
        .in("id", [...scoped.keys()]);
      return (filter ? query.or(filter) : query)
        .order("name")
        .order("id")
        .range(from, to);
    },
    1,
    STUDENT_LIMIT,
    "premium assigned students",
  );
  return {
    total,
    items: items.map(({ id, name }) => {
      const student = scoped.get(id);
      return {
        id,
        name,
        grade: student?.grade ?? null,
        className: student?.className ?? "",
        number: student?.number ?? null,
      };
    }),
  };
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
