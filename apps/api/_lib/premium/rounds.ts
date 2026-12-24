// 정기 회차와 옵션 신청(premium_rounds).

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { mustRead } from "#api/_lib/db/must.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { ACTIVE } from "#api/_lib/premium/designations.js";

/** 지정 기록이 있는 탈퇴하지 않은 학생의 프리미엄 기관 지금 학년도. 아니면 404. */
export async function readPremiumSchoolYear(
  db: SupabaseClient,
  studentId: string,
): Promise<number> {
  const row = await mustRead<{ tenant: { school_year: number } } | null>(
    db
      .from("premium_designations")
      .select(
        "tenant:tenants!premium_designations_tenant_id_fkey(school_year), student:profiles!premium_designations_student_id_fkey!inner(id)",
      )
      .eq("student_id", studentId)
      .or(ACTIVE, { referencedTable: "student" })
      .order("released_at", { ascending: false, nullsFirst: true })
      .limit(1)
      .maybeSingle(),
    "premium student",
  );
  if (!row) {
    throw new ProblemError(
      404,
      "프리미엄 회원을 찾을 수 없습니다.",
      PROBLEM_CODE.NOT_FOUND,
    );
  }
  return row.tenant.school_year;
}

/** 고른 정기 회차를 만든다. unique 열이 겹치는 회차는 그대로 둔다. */
export async function createRounds(
  db: SupabaseClient,
  studentId: string,
  schoolYear: number,
  rounds: { item: string; round: number }[],
): Promise<void> {
  await mustRead(
    db.from("premium_rounds").upsert(
      rounds.map(({ item, round }) => ({
        student_id: studentId,
        school_year: schoolYear,
        item,
        round,
        status: "등록",
      })),
      {
        onConflict: "student_id,school_year,item,round",
        ignoreDuplicates: true,
      },
    ),
    "premium rounds create",
  );
}
