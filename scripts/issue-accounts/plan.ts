// 명단을 읽고 판정과 반까지 정한 결과. check 와 issue 가 같이 쓴다. 읽기만 한다.

import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type Judgement,
  judgeRoster,
} from "@winning/api/_lib/issued-account/judge.js";
import { type RosterRow, readRoster } from "./roster.js";
import { type Groups, loadGroups, loadTenant, type Tenant } from "./tenant.js";
import type { RunInput } from "./types.js";

export type Role = "student" | "parent";

/** 발급 단위. 여러 줄에 있는 같은 학부모는 한 사람이다. */
export interface Person {
  key: string;
  no: string;
  role: Role;
  name: string;
  phone: string | null;
  row: RosterRow;
  judgement: Judgement;
}

type ClassProblem = "UNKNOWN_GROUP" | "GROUP_CLASS_COUNT" | "CLASS_GRADE";

export interface PlanRow {
  row: RosterRow;
  studentKey: string;
  parentKey: string | null;
  classId: string | null;
  classProblem: ClassProblem | null;
  mentorMismatch: boolean;
}

export interface Plan {
  tenant: Tenant;
  rows: PlanRow[];
  people: Person[];
}

// 학적 표는 중1부터 고3만 받는다. 그 밖의 학년은 학년 없는 반에만 들어간다(fn_premium_designate).
const SCHOOL_GRADES = ["중1", "중2", "중3", "고1", "고2", "고3"];

function classFor(row: RosterRow, groups: Groups) {
  const failed = (classProblem: ClassProblem) => ({
    classId: null,
    classProblem,
    mentorMismatch: false,
  });
  // 빈 그룹은 값 문제로 따로 찍는다.
  if (!row.group) {
    return { classId: null, classProblem: null, mentorMismatch: false };
  }
  const classes = groups.get(row.group);
  if (!classes) return failed("UNKNOWN_GROUP");
  const [only, second] = classes;
  if (!only || second) return failed("GROUP_CLASS_COUNT");
  const grade = SCHOOL_GRADES.includes(row.grade ?? "") ? row.grade : null;
  if (row.grade && only.grade && only.grade !== grade) {
    return failed("CLASS_GRADE");
  }
  return {
    classId: only.id,
    classProblem: null,
    mentorMismatch:
      row.mentor.replace(/\s/g, "") !== only.teacher.replace(/\s/g, ""),
  };
}

export async function loadPlan(
  admin: SupabaseClient,
  input: RunInput,
): Promise<Plan> {
  const roster = readRoster(readFileSync(input.roster), input.period, {
    secondParent: input.secondParent,
  });
  const tenant = await loadTenant(admin, input.tenant);
  const groups = await loadGroups(admin, tenant);

  const entries = roster.flatMap((row) => {
    const student = {
      key: `${row.no}:student`,
      familyKey: row.no,
      role: "student" as const,
      name: row.student.name,
      phone: row.student.phone,
      guardianPhone: row.parent?.phone ?? null,
      row,
    };
    if (!row.parent) return [student];
    return [
      student,
      {
        key: `${row.no}:parent`,
        familyKey: row.no,
        role: "parent" as const,
        name: row.parent.name,
        phone: row.parent.phone,
        guardianPhone: null,
        row,
      },
    ];
  });
  const judged = await judgeRoster(admin, entries);
  const byKey = new Map(judged.map((j) => [j.key, j]));

  const people = new Map<string, Person>();
  const personKeyOf = (key: string) => byKey.get(key)?.personKey ?? key;
  for (const entry of entries) {
    const judgement = byKey.get(entry.key) as Judgement;
    if (people.has(judgement.personKey)) continue;
    people.set(judgement.personKey, {
      key: judgement.personKey,
      no: entry.row.no,
      role: entry.role,
      name: entry.name,
      phone: entry.phone,
      row: entry.row,
      judgement,
    });
  }

  return {
    tenant,
    people: [...people.values()],
    rows: roster.map((row) => ({
      row,
      studentKey: personKeyOf(`${row.no}:student`),
      parentKey: row.parent ? personKeyOf(`${row.no}:parent`) : null,
      ...classFor(row, groups),
    })),
  };
}
