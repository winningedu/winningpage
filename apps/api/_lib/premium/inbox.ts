// 알림함에서 학부모가 볼 수 있는 학생. 계약 학부모가 바뀌거나 연결이 끊긴 학생의 알림은 가린다(NOTI-007).
// 쪽 나눔과 건수가 맞으려면 쪽을 읽은 뒤가 아니라 조회 조건으로 걸러야 한다.

import { mustRead } from "#api/_lib/db/must.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";
import type { Db } from "#api/_lib/types.js";

/** 학부모가 아니면 null(받은 알림을 모두 본다). */
export async function inboxStudents(
  db: Db,
  userId: string,
): Promise<string[] | null> {
  const profile = await mustRead<{ member_type: string | null } | null>(
    db.from("profiles").select("member_type").eq("id", userId).maybeSingle(),
    "premium inbox profile",
  );
  if (profile?.member_type !== "parent") return null;
  const contracts = await mustRead<{ student_id: string }[]>(
    db
      .from("premium_designations")
      .select("student_id")
      .eq("contract_parent_id", userId)
      .is("released_at", null),
    "premium inbox contracts",
  );
  const students = await Promise.all(
    contracts.map(async ({ student_id }) =>
      (await isParentOfChild(db, userId, student_id)) ? student_id : null,
    ),
  );
  return students.filter((id) => id !== null);
}
