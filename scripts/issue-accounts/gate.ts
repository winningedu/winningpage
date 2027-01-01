// issue 가 멈출지 정한다. check 도 같은 판단을 써서 마지막 줄과 종료 코드가 issue 와 같다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { query } from "./db.js";
import { decide, parseConfirm } from "./decide.js";
import type { Person, Plan } from "./plan.js";
import { listNos, ROLE_LABEL } from "./report.js";
import type { Print } from "./types.js";

export const LAST_LINE = {
  ready: "문제 없음. issue를 돌려도 됩니다",
  stopped: "멈춤: 아무것도 쓰지 않았습니다",
  done: "문제 없이 끝났습니다",
  failed:
    "끝났지만 실패가 있습니다. 위 줄을 고친 뒤 같은 명령을 다시 돌려 주세요",
} as const;

// 여러 줄에 한꺼번에 생기는 코드라 No 를 모아 찍는다.
const GROUPED = ["CONFIRM_REQUIRED", "CANNOT_ISSUE_NEW"];
const PER_ROW = ["CANNOT_USE_EXISTING", "NAME_THE_ROLE"];

async function sameNameMembers(admin: SupabaseClient, people: Person[]) {
  const named = people.filter((p) => p.judgement.reason === "SAME_NAME");
  const found = await Promise.all(
    named.map((p) =>
      query<{ id: string }[]>(
        admin
          .from("profiles")
          .select("id")
          .eq("name", p.name)
          .eq("member_type", p.role),
      ),
    ),
  );
  return new Map(
    named.map((p, i) => [p.key, (found[i] ?? []).map((m) => m.id)]),
  );
}

/** 판정 출력(printReport)에 없는 까닭만 더 찍는다. */
export async function gate(
  admin: SupabaseClient,
  plan: Plan,
  confirm: string,
  print: Print,
) {
  const confirms = parseConfirm(confirm);
  const { decisions, blocked } = decide(
    plan.people,
    confirms,
    await sameNameMembers(admin, plan.people),
  );
  for (const code of GROUPED) {
    for (const role of ["student", "parent"] as const) {
      const nos = blocked
        .filter((b) => b.code === code && b.role === role)
        .map((b) => b.no);
      listNos(print, `${code} ${ROLE_LABEL[role]}`, nos);
    }
  }
  for (const { no, role, code } of blocked) {
    if (PER_ROW.includes(code)) print(`${no} ${ROLE_LABEL[role]} ${code}`);
  }
  if (plan.people.length === 0) print("ROSTER_EMPTY");

  const stopped =
    plan.people.length === 0 ||
    blocked.length > 0 ||
    plan.rows.some((r) => r.row.problems.length > 0 || r.classProblem) ||
    plan.tenant.product_kind !== "프리미엄";
  return { decisions, stopped };
}
