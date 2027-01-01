// 확인 플래그를 판정에 적용한다. 넘길 수 있는 것은 이미 회원(existing)과 이름만 같은 확인 필요(existing, new)뿐이다.

import { CliError } from "./errors.js";
import type { Person, Role } from "./plan.js";

export interface Confirm {
  no: string;
  role: Role | null;
  choice: "existing" | "new";
}

export type Decision =
  | { action: "issue" }
  | { action: "issued_before" | "existing"; profileId: string };

interface Blocked {
  no: string;
  role: Role;
  code: string;
}

export function parseConfirm(text: string): Confirm[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^(\d+)(?::(student|parent))?=(existing|new)$/.exec(part);
      if (!match) throw new CliError("BAD_CONFIRM");
      return {
        no: match[1] as string,
        role: (match[2] ?? null) as Role | null,
        choice: match[3] as Confirm["choice"],
      };
    });
}

const confirmable = ({ judgement }: Person) =>
  judgement.verdict === "already_member" || judgement.reason === "SAME_NAME";

/** sameName 은 이름만 같은 사람마다 이름과 역할이 같은 회원 id 다. */
export function decide(
  people: Person[],
  confirms: Confirm[],
  sameName: Map<string, string[]>,
) {
  for (const { no } of confirms) {
    if (!people.some((p) => p.no === no)) {
      throw new CliError(`UNKNOWN_CONFIRM_NO ${no}`);
    }
  }
  const decisions = new Map<string, Decision>();
  const blocked: Blocked[] = [];

  for (const person of people) {
    const { key, no, role, judgement } = person;
    const block = (code: string) => blocked.push({ no, role, code });
    const { verdict, profileId = "" } = judgement;
    if (verdict === "new") {
      decisions.set(key, { action: "issue" });
      continue;
    }
    if (verdict === "already_issued") {
      decisions.set(key, { action: "issued_before", profileId });
      continue;
    }
    if (!confirmable(person)) {
      block(judgement.reason ?? "NEEDS_REVIEW");
      continue;
    }
    const mine = confirms.filter((c) => c.no === no);
    const confirm =
      mine.find((c) => c.role === role) ?? mine.find((c) => c.role === null);
    if (!confirm) {
      block(judgement.reason ?? "CONFIRM_REQUIRED");
      continue;
    }
    // 역할 없는 확인 하나를 두 사람에게 같이 적용하지 않는다.
    const both = people.filter((p) => p.no === no && confirmable(p)).length > 1;
    if (confirm.role === null && both) {
      block("NAME_THE_ROLE");
    } else if (verdict === "already_member") {
      if (confirm.choice === "new") block("CANNOT_ISSUE_NEW");
      else decisions.set(key, { action: "existing", profileId });
    } else if (confirm.choice === "new") {
      decisions.set(key, { action: "issue" });
    } else {
      const [only, second] = sameName.get(key) ?? [];
      if (!only || second) block("CANNOT_USE_EXISTING");
      else decisions.set(key, { action: "existing", profileId: only });
    }
  }
  return { decisions, blocked };
}
