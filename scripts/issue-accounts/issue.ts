// 명단의 계정 발급, 가족 연결과 지정. 판정과 쓰기 규칙은 apps/api/_lib/issued-account 의 함수가 갖고,
// 여기서는 순서와 발급 파일만 맡는다. 화면에는 No, 코드, 건수만 찍는다.

import { basename } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  newCredential,
  newTempSecret,
} from "@winning/api/_lib/issued-account/credentials.js";
import { linkAndDesignate } from "@winning/api/_lib/issued-account/family.js";
import { issueAccount } from "@winning/api/_lib/issued-account/issue.js";
import { mobileDigits } from "@winning/api/_lib/issued-account/phones.js";
import type { Actor } from "@winning/api/_lib/issued-account/types.js";
import { ymdIn } from "@winning/core/time/day.js";
import { query } from "./db.js";
import { type Decision, decide, parseConfirm } from "./decide.js";
import { CliError } from "./errors.js";
import { failureText, NOTE } from "./notes.js";
import { operatorActor } from "./operator.js";
import { loadPlan, type Person, type Plan } from "./plan.js";
import { printReport, ROLE_LABEL } from "./report.js";
import type { Print, RunInput } from "./types.js";
import { createIssueFile, type IssueLine, outputFolder } from "./workbook.js";

export interface IssueInput extends RunInput {
  operator: string;
  out: string;
  confirm: string;
}

export interface IssueIo {
  print: Print;
  /** 첫 쓰기 전에 부른다. 거절하면 던진다. */
  confirmWrite: (people: number) => Promise<void>;
}

interface Context {
  admin: SupabaseClient;
  actor: Actor;
  plan: Plan;
  input: IssueInput;
  print: Print;
}

type Lines = Map<string, IssueLine>;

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

/** 명단이나 DB 를 고치기 전에는 쓰지 않는 까닭. */
function blockers(plan: Plan, decided: ReturnType<typeof decide>): string[] {
  return [
    ...decided.blocked.map((b) => `${b.no} ${ROLE_LABEL[b.role]} ${b.code}`),
    ...plan.rows.flatMap(({ row, classProblem }) => [
      ...row.problems.map((p) => `${row.no} 값 ${p.code} ${p.column}`),
      ...(classProblem ? [`${row.no} ${classProblem}`] : []),
    ]),
    ...(plan.tenant.product_kind === "프리미엄" ? [] : ["TENANT_NOT_PREMIUM"]),
  ];
}

/** 새로 낼 사람의 아이디와 임시 비밀번호를 모두 정한다. */
function newCredentials(people: Person[], year: string) {
  const credentials = new Map<string, ReturnType<typeof newCredential>>();
  const used = new Set<string>();
  for (const { key } of people) {
    let next = newCredential(year);
    while (used.has(next.loginId)) next = newCredential(year);
    used.add(next.loginId);
    credentials.set(key, next);
  }
  return credentials;
}

async function firstLines(
  { admin, plan }: Context,
  decisions: Map<string, Decision>,
  credentials: ReturnType<typeof newCredentials>,
): Promise<Lines> {
  const before = [...decisions.values()].flatMap((d) =>
    d.action === "issued_before" ? [d.profileId] : [],
  );
  const [usernames, { expiresAt }] = await Promise.all([
    query<{ id: string; username: string | null }[]>(
      admin.from("profiles").select("id, username").in("id", before),
    ),
    newTempSecret(""),
  ]);
  const expiresOn = ymdIn(expiresAt, plan.tenant.time_zone);

  return new Map(
    plan.people.map(({ key, no, role, name }) => {
      const decision = decisions.get(key) as Decision;
      const credential = credentials.get(key);
      const line: IssueLine = {
        no,
        role: ROLE_LABEL[role],
        name,
        loginId: "",
        tempPassword: "",
        expiresOn: "",
        note: NOTE.existing,
      };
      if (credential) {
        Object.assign(line, credential, { expiresOn, note: NOTE.new });
      } else if (decision.action === "issued_before") {
        const found = usernames.find((u) => u.id === decision.profileId);
        line.loginId = found?.username ?? "";
        line.note = NOTE.issuedBefore;
      }
      return [key, line];
    }),
  );
}

/** 한 사람 발급. 결과를 line 에 반영하고 발급됐으면 프로필 id 를 돌려준다. */
async function issuePerson(
  { admin, actor, plan, input, print }: Context,
  person: Person,
  line: IssueLine,
) {
  const { key, role, name, phone, row } = person;
  const isStudent = role === "student";
  const failed = (status: string, code: string, note: string) => {
    print(`${person.no} ${ROLE_LABEL[role]} ${status} ${code}`);
    line.note = note;
  };
  const dropCredential = () =>
    Object.assign(line, { loginId: "", tempPassword: "", expiresOn: "" });
  try {
    const outcome = await issueAccount(admin, actor, {
      key,
      yearDigits: input.year,
      role,
      name,
      phone,
      guardianPhone: isStudent ? (row.parent?.phone ?? null) : null,
      schoolName: isStudent ? row.student.schoolName : null,
      birthDate: isStudent ? row.student.birthDate : null,
      timeZone: plan.tenant.time_zone,
      credential: { loginId: line.loginId, tempPassword: line.tempPassword },
    });
    if (outcome.status === "failed") {
      dropCredential();
      failed("failed", outcome.code, failureText(outcome.code));
      return null;
    }
    // 겹쳐서 아이디가 바뀌었을 수 있다.
    line.loginId = outcome.loginId;
    line.expiresOn = ymdIn(outcome.tempExpiresAt, plan.tenant.time_zone);
    if (outcome.status === "unknown") {
      failed("unknown", "DB_UNCONFIRMED", NOTE.unknown);
      return null;
    }
    return outcome.profileId;
  } catch {
    failed("unknown", "UNEXPECTED", NOTE.unknown);
    return null;
  }
}

/** 학부모가 같은 줄은 한 가족이다. */
function families(plan: Plan) {
  const grouped = new Map<string, Plan["rows"]>();
  for (const row of plan.rows) {
    const key = row.parentKey ?? row.studentKey;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  return [...grouped.values()];
}

async function designateFamilies(
  { admin, actor, plan, print }: Context,
  profileIds: Map<string, string>,
  lines: Lines,
  save: () => void,
) {
  const count = {
    designated: 0,
    already_designated: 0,
    parent_filled: 0,
    failed: 0,
  };
  for (const rows of families(plan)) {
    const parentKey = rows[0]?.parentKey;
    let outcomes: { key: string; status: string; code?: string }[];
    try {
      outcomes = await linkAndDesignate(admin, actor, {
        parent: parentKey
          ? { key: parentKey, profileId: profileIds.get(parentKey) ?? null }
          : null,
        students: rows.map(({ row, studentKey, classId }) => ({
          key: studentKey,
          profileId: profileIds.get(studentKey) ?? null,
          tenantId: plan.tenant.id,
          classId: classId as string,
          grade: row.grade as "고1",
          startDate: row.startDate as string,
          endDate: row.endDate as string,
          rosterPhone:
            mobileDigits(row.student.phone) ??
            mobileDigits(row.parent?.phone ?? null) ??
            null,
        })),
      });
    } catch {
      outcomes = rows.map(({ studentKey }) => ({
        key: studentKey,
        status: "not_designated",
        code: "UNEXPECTED",
      }));
    }
    for (const { key, status, code } of outcomes) {
      if (!code) {
        count[status as keyof typeof count] += 1;
        continue;
      }
      count.failed += 1;
      const line = lines.get(key) as IssueLine;
      print(`${line.no} 학생 ${status} ${code}`);
      // 계정을 만들지 못한 줄은 그 까닭이 이미 적혀 있다.
      if (code !== "NOT_ISSUED") {
        line.note = `${line.note}. 프리미엄 지정을 하지 못했습니다: ${failureText(code)}`;
      }
    }
    save();
  }
  return count;
}

export async function issue(
  admin: SupabaseClient,
  input: IssueInput,
  { print, confirmWrite }: IssueIo,
): Promise<number> {
  const confirms = parseConfirm(input.confirm);
  const plan = await loadPlan(admin, input);
  printReport(plan, print);
  const actor = await operatorActor(admin, input.operator);
  const decided = decide(
    plan.people,
    confirms,
    await sameNameMembers(admin, plan.people),
  );
  const reasons = blockers(plan, decided);
  if (reasons.length > 0) {
    print("멈춤: 아무것도 쓰지 않았습니다");
    for (const reason of reasons) print(reason);
    return 1;
  }
  if (plan.people.length === 0) throw new CliError("ROSTER_EMPTY");

  const folder = outputFolder(input.out);
  await confirmWrite(plan.people.length);

  const context = { admin, actor, plan, input, print };
  const { decisions } = decided;
  const toIssue = plan.people.filter(
    (p) => decisions.get(p.key)?.action === "issue",
  );
  const lines = await firstLines(
    context,
    decisions,
    newCredentials(toIssue, input.year),
  );
  // 발급을 시작하기 전에 아이디와 임시 비밀번호를 파일에 남긴다.
  const file = createIssueFile(folder, [...lines.values()]);
  const save = () => file.write([...lines.values()]);
  print(`발급 파일: ${basename(file.path)}`);

  const profileIds = new Map<string, string>();
  for (const [key, decision] of decisions) {
    if (decision.action !== "issue") profileIds.set(key, decision.profileId);
  }
  let issued = 0;
  for (const person of toIssue) {
    const id = await issuePerson(
      context,
      person,
      lines.get(person.key) as IssueLine,
    );
    if (id) {
      profileIds.set(person.key, id);
      issued += 1;
    }
    save();
  }
  const designation = await designateFamilies(context, profileIds, lines, save);

  const total = (action: Decision["action"]) =>
    [...decisions.values()].filter((d) => d.action === action).length;
  const failed = toIssue.length - issued;
  print(
    `결과: 발급 ${issued}, 이미 발급 ${total("issued_before")}, 쓰던 계정 ${total("existing")}, 발급 실패 ${failed}`,
  );
  print(
    `지정: 새로 ${designation.designated}, 이미 지정 ${designation.already_designated}, 학부모 채움 ${designation.parent_filled}, 지정 실패 ${designation.failed}`,
  );
  return failed + designation.failed > 0 ? 1 : 0;
}
