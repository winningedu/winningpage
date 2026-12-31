// 명단 판정. 읽기만 한다. 결과에는 행 키, 판정, 사유 코드만 싣고 이름과 번호는 싣지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  digitsOf,
  mobileDigits,
  ownNumber,
} from "#api/_lib/issued-account/phones.js";
import type { MemberRole } from "#api/_lib/issued-account/types.js";

export const rosterSchema = z.array(
  z.object({
    key: z.string().min(1),
    familyKey: z.string().min(1),
    role: z.enum(["student", "parent"]),
    name: z.string(),
    phone: z.string().nullable(),
    guardianPhone: z.string().nullable(),
  }),
);

export type ReviewReason =
  | "MISSING_VALUE"
  | "BAD_FORMAT"
  | "DUPLICATE_ROW"
  | "SAME_NUMBER"
  | "SAME_NAME"
  | "ROLE_MISMATCH"
  | "MULTIPLE_MATCH"
  | "OTHER_PARENT";

export interface Judgement {
  key: string;
  /** 합친 학부모 행은 첫 행의 key 다. 발급은 personKey 마다 한 번이다. */
  personKey: string;
  verdict: "new" | "already_issued" | "already_member" | "needs_review";
  reason?: ReviewReason;
  profileId?: string;
}

interface Person {
  key: string;
  personKey: string;
  familyKey: string;
  role: MemberRole;
  name: string;
  own: string | null;
  guardian: string | null;
  reason?: ReviewReason;
}

interface Member {
  id: string;
  name: string | null;
  member_type: string | null;
  phone: string | null;
  guardian_phone: string | null;
}

// PostgREST 는 한 번에 1000행까지만 준다(config.toml max_rows).
const MAX_ROWS = 1000;
const CHUNK = 20;

const numbers = (p: Person) => [p.own, p.guardian].filter((n) => n !== null);

function readRows(rows: z.output<typeof rosterSchema>): Person[] {
  const phones = rows.map((row) => ({
    row,
    phone: mobileDigits(row.phone),
    guardian: mobileDigits(row.guardianPhone),
  }));
  const familyParent = (familyKey: string) =>
    phones.find(
      (p) =>
        p.row.familyKey === familyKey && p.row.role === "parent" && p.phone,
    )?.phone ?? null;

  return phones.map(({ row, phone, guardian }) => {
    const isStudent = row.role === "student";
    const parentNumber = isStudent ? familyParent(row.familyKey) : null;
    const person: Person = {
      key: row.key,
      personKey: row.key,
      familyKey: row.familyKey,
      role: row.role,
      name: row.name.trim(),
      own: isStudent
        ? ownNumber(phone ?? null, [guardian ?? null, parentNumber])
        : (phone ?? null),
      guardian: isStudent ? (guardian ?? parentNumber) : null,
    };
    if (phone === undefined || guardian === undefined) {
      person.reason = "BAD_FORMAT";
    } else if (
      !person.name ||
      (isStudent ? numbers(person).length === 0 : !person.own)
    ) {
      person.reason = "MISSING_VALUE";
    }
    return person;
  });
}

/** 같은 이름과 번호의 학부모를 합치고, 명단 안에서 서로 겹치는 사람을 표시한다. */
function checkRoster(people: Person[]) {
  const valid = people.filter((p) => !p.reason);
  const parents = new Map<string, string>();
  for (const p of valid) {
    if (p.role !== "parent") continue;
    const id = `${p.name}|${p.own}`;
    p.personKey = parents.get(id) ?? p.key;
    parents.set(id, p.personKey);
  }
  const clashes = (test: (a: Person, b: Person) => boolean) =>
    valid.filter((a) =>
      valid.some((b) => a.personKey !== b.personKey && test(a, b)),
    );
  const duplicates = clashes(
    (a, b) =>
      a.name === b.name && numbers(a).some((n) => numbers(b).includes(n)),
  );
  const sameNumber = clashes((a, b) => a.own !== null && a.own === b.own);
  for (const p of duplicates) p.reason = "DUPLICATE_ROW";
  for (const p of sameNumber) p.reason ??= "SAME_NUMBER";
}

const readFailed = () => new Error("roster judge read failed");

async function readAll<T>(
  items: string[],
  query: (chunk: string[]) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const { data, error } = await query(items.slice(i, i + CHUNK));
    const rows = data as T[] | null;
    // 잘린 결과로 "새 계정"이라 판정하지 않는다.
    if (error || !rows || rows.length >= MAX_ROWS) throw readFailed();
    out.push(...rows);
  }
  return out;
}

/** 저장된 번호에는 붙임표나 빈칸이 있을 수 있어 덩어리 사이를 열어 두고, 숫자 비교는 받은 뒤에 한다. */
const numberFilter = (chunk: string[]) =>
  chunk
    .flatMap((n) => {
      const pattern = `*${n.slice(0, 3)}*${n.slice(3, -4)}*${n.slice(-4)}*`;
      return [`phone.ilike.${pattern}`, `guardian_phone.ilike.${pattern}`];
    })
    .join(",");

async function readMembers(
  admin: SupabaseClient,
  people: Person[],
): Promise<Member[]> {
  const columns = "id, name, member_type, phone, guardian_phone";
  const names = [...new Set(people.map((p) => p.name))];
  const phoneList = [...new Set(people.flatMap(numbers))];
  const byName = await readAll<Member>(names, (chunk) =>
    admin.from("profiles").select(columns).in("name", chunk),
  );
  const byNumber = await readAll<Member>(phoneList, (chunk) =>
    admin.from("profiles").select(columns).or(numberFilter(chunk)),
  );
  return [...new Map([...byName, ...byNumber].map((m) => [m.id, m])).values()];
}

function matchMember(
  person: Person,
  members: Member[],
): Judgement | { member: Member } {
  const review = (reason: ReviewReason): Judgement => ({
    key: person.key,
    personKey: person.personKey,
    verdict: "needs_review",
    reason,
  });
  if (person.reason) return review(person.reason);

  const sameName = members.filter((m) => m.name?.trim() === person.name);
  const matched = sameName.filter((m) =>
    [digitsOf(m.phone), digitsOf(m.guardian_phone)].some((n) =>
      numbers(person).includes(n),
    ),
  );
  const [first, second] = matched;
  if (second) return review("MULTIPLE_MATCH");
  if (first) {
    return first.member_type === person.role
      ? { member: first }
      : review("ROLE_MISMATCH");
  }
  // 학부모 번호를 guardian_phone 에 둔 회원은 그 학부모의 자녀라 겹침이 아니다.
  const taken = members.some(
    (m) =>
      person.own !== null &&
      (digitsOf(m.phone) === person.own ||
        (person.role === "student" &&
          digitsOf(m.guardian_phone) === person.own)),
  );
  if (taken) return review("SAME_NUMBER");
  if (sameName.length > 0) return review("SAME_NAME");
  return { key: person.key, personKey: person.personKey, verdict: "new" };
}

export async function judgeRoster(
  admin: SupabaseClient,
  roster: z.input<typeof rosterSchema>,
): Promise<Judgement[]> {
  const people = readRows(rosterSchema.parse(roster));
  checkRoster(people);

  const members = await readMembers(
    admin,
    people.filter((p) => !p.reason),
  );
  const matches = people.map((p) => matchMember(p, members));
  const memberIds = matches.flatMap((m) =>
    "member" in m ? [m.member.id] : [],
  );
  const issued = new Set(
    (
      await readAll<{ profile_id: string }>(memberIds, (chunk) =>
        admin
          .from("issued_accounts")
          .select("profile_id")
          .in("profile_id", chunk),
      )
    ).map((row) => row.profile_id),
  );
  const judged = matches.map((match, i): Judgement => {
    if (!("member" in match)) return match;
    const { key, personKey } = people[i] as Person;
    const profileId = match.member.id;
    return {
      key,
      personKey,
      verdict: issued.has(profileId) ? "already_issued" : "already_member",
      profileId,
    };
  });
  return flagOtherParent(admin, people, judged);
}

/** 이미 있는 학생에게 명단 학부모가 아닌 학부모가 연결돼 있으면 확인 필요로 바꾼다. */
async function flagOtherParent(
  admin: SupabaseClient,
  people: Person[],
  judged: Judgement[],
): Promise<Judgement[]> {
  const studentIds = judged.flatMap((j, i) =>
    people[i]?.role === "student" && j.profileId ? [j.profileId] : [],
  );
  const links = await readAll<{ student_id: string; parent_id: string }>(
    studentIds,
    (chunk) =>
      admin
        .from("parent_child_links")
        .select("student_id, parent_id")
        .eq("status", "approved")
        .in("student_id", chunk),
  );
  return judged.map((judgement, i) => {
    const link = links.find((l) => l.student_id === judgement.profileId);
    if (!link) return judgement;
    const parents = judged.filter(
      (_, j) =>
        people[j]?.role === "parent" &&
        people[j]?.familyKey === people[i]?.familyKey,
    );
    if (
      parents.length === 0 ||
      parents.some((p) => p.profileId === link.parent_id)
    ) {
      return judgement;
    }
    return { ...judgement, verdict: "needs_review", reason: "OTHER_PARENT" };
  });
}
