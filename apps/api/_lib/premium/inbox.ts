// 알림함에서 학부모가 볼 수 있는 알림. 계약 학부모가 바뀌거나 연결이 끊긴 학생의 알림은 가리고,
// 자료 도착 알림(N-04, N-06)은 열람 동의 판정(U2)까지 통과해야 보인다(NOTI-007).
// 쪽 나눔과 건수가 맞으려면 쪽을 읽은 뒤가 아니라 조회 조건으로 걸러야 한다.

import { mustRead } from "#api/_lib/db/must.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";
import { canParentView } from "#api/_lib/premium/parentView.js";
import type { Db } from "#api/_lib/types.js";

interface ParentScope {
  /** 지금 열려 있는 계약 지정. 지난 지정의 알림은 새로 동의해도 다시 보이지 않는다. */
  designations: string[];
  /** PostgREST or 조건. 동의가 없는 학생이 있을 때만 있다. */
  materialFilter: string | null;
}

/** 학부모가 아니면 null(받은 알림을 모두 본다). */
export async function inboxScope(
  db: Db,
  userId: string,
): Promise<ParentScope | null> {
  const profile = await mustRead<{ member_type: string | null } | null>(
    db.from("profiles").select("member_type").eq("id", userId).maybeSingle(),
    "premium inbox profile",
  );
  if (profile?.member_type !== "parent") return null;
  const contracts = await mustRead<{ id: string; student_id: string }[]>(
    db
      .from("premium_designations")
      .select("id, student_id")
      .eq("contract_parent_id", userId)
      .is("released_at", null),
    "premium inbox contracts",
  );
  const students = await Promise.all(
    contracts.map(async ({ student_id }) =>
      (await isParentOfChild(db, userId, student_id)) ? student_id : null,
    ),
  );
  const linked = students.filter((id) => id !== null);
  const now = new Date().toISOString();
  const views = await Promise.all(
    linked.map((id) => canParentView(db, userId, id, { from: now, to: now })),
  );
  const shared = linked.filter((_, index) => views[index]);
  const designations = contracts
    .filter(({ student_id }) => linked.includes(student_id))
    .map(({ id }) => id);
  if (shared.length === linked.length) {
    return { designations, materialFilter: null };
  }
  const allowed = ["notification_id.not.in.(N-04,N-06)"];
  if (shared.length > 0) allowed.push(`student_id.in.(${shared.join(",")})`);
  return { designations, materialFilter: allowed.join(",") };
}
