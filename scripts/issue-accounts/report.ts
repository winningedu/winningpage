// 화면에 찍는 판정 요약. 줄 번호, 판정, 건수, 코드만 싣는다.

import type { Plan, PlanRow, Role } from "./plan.js";
import type { Print } from "./types.js";

export const ROLE_LABEL: Record<Role, "학생" | "학부모"> = {
  student: "학생",
  parent: "학부모",
};

const VERDICTS = [
  "new",
  "already_issued",
  "already_member",
  "needs_review",
] as const;

const BLANK_COLUMNS = [
  "이름",
  "학생전화",
  "학부모전화",
  "학년",
  "그룹",
  "이용 시작일",
  "이용 종료일",
];

export function printReport(plan: Plan, print: Print) {
  print(`명단 ${plan.rows.length}줄, 사람 ${plan.people.length}명`);
  const counts = VERDICTS.map(
    (verdict) =>
      `${verdict} ${plan.people.filter((p) => p.judgement.verdict === verdict).length}`,
  );
  print(`판정: ${counts.join(", ")}`);
  for (const { no, role, judgement } of plan.people) {
    if (judgement.verdict === "new") continue;
    print(
      `${no} ${ROLE_LABEL[role]} ${judgement.verdict} ${judgement.reason ?? "-"}`,
    );
  }

  const blanks = BLANK_COLUMNS.map(
    (column) =>
      `${column} ${plan.rows.filter((r) => r.row.blanks.includes(column)).length}`,
  );
  print(`빈 칸: ${blanks.join(", ")}`);
  for (const { row } of plan.rows) {
    for (const { code, column } of row.problems) {
      print(`${row.no} 값 ${code} ${column}`);
    }
  }

  const listed = (title: string, test: (row: PlanRow) => boolean) => {
    const nos = plan.rows.filter(test).map((r) => r.row.no);
    if (nos.length > 0) print(`${title}: ${nos.length}건 (${nos.join(", ")})`);
  };
  const filled = plan.rows.filter((r) => r.row.parentNameFilled).length;
  print(`학부모 이름을 채운 줄 ${filled}`);
  listed("학부모2가 있는 줄", (r) => r.row.hasSecondParent);
  listed("명단의 그룹이 없는 줄", (r) => r.classProblem === "UNKNOWN_GROUP");
  listed(
    "담당 선생님이 있는 반이 하나가 아닌 줄",
    (r) => r.classProblem === "GROUP_CLASS_COUNT",
  );
  listed(
    "반의 학년이 명단 학년과 다른 줄",
    (r) => r.classProblem === "CLASS_GRADE",
  );
  listed("담당멘토가 반 선생님과 다른 줄", (r) => r.mentorMismatch);
  listed("S/A 값이 S나 A가 아닌 줄", (r) => r.row.badServiceType);
  if (plan.tenant.product_kind !== "프리미엄") {
    print("기관 종류가 프리미엄이 아니라 issue 는 멈춥니다");
  }
}
