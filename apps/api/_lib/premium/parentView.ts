// 학부모가 자녀의 자료를 볼 수 있는지는 DB 함수 하나가 정한다(프리미엄 제한 구간, 계약 학부모, 선택 동의).
// 앱에서 규칙을 다시 쓰지 않는다. 조회에 실패하면 던진다(통과시키지 않는다).

import { mapBounded } from "@winning/core/concurrency/mapBounded.js";
import { must } from "#api/_lib/db/must.js";
import type { Db } from "#api/_lib/types.js";

/** 자료가 걸치는 시각 구간(UTC). */
export interface ParentViewSpan {
  from: string;
  to: string;
}

// 목록에서 판정을 함께 시작하는 한도.
const JUDGE_CONCURRENCY = 10;

export async function canParentView(
  db: Db,
  parentId: string,
  studentId: string,
  span: ParentViewSpan,
): Promise<boolean> {
  const allowed = must(
    await db.rpc("fn_premium_parent_can_view", {
      p_parent: parentId,
      p_student: studentId,
      p_from: span.from,
      p_to: span.to,
    }),
    "fn_premium_parent_can_view 호출 실패",
  );
  return allowed === true;
}

const isOrdered = ({ from, to }: ParentViewSpan) =>
  Date.parse(from) <= Date.parse(to);
const earlier = (a: string, b: string) =>
  Date.parse(b) < Date.parse(a) ? b : a;
const later = (a: string, b: string) => (Date.parse(b) > Date.parse(a) ? b : a);

export async function filterParentVisible<T>(
  db: Db,
  parentId: string,
  studentId: string,
  rows: T[],
  spanOf: (row: T) => ParentViewSpan,
): Promise<T[]> {
  const spans = rows.map(spanOf);
  // 감싸는 구간이 열려 있으면 그 안의 행도 모두 열려 있다. 뒤집힌 구간의 행은 DB 가 그 행만 막으므로 묶지 않는다.
  if (spans.length > 1 && spans.every(isOrdered)) {
    const enclosing = {
      from: spans.map((s) => s.from).reduce(earlier),
      to: spans.map((s) => s.to).reduce(later),
    };
    if (await canParentView(db, parentId, studentId, enclosing)) return rows;
  }
  const verdicts = await mapBounded(spans, JUDGE_CONCURRENCY, (span) =>
    canParentView(db, parentId, studentId, span),
  );
  return rows.filter((_, index) => verdicts[index]);
}
