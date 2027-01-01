// 한 가족의 연결과 지정. 발급(학생, 학부모) 뒤에 부른다. 다시 돌려도 있는 연결과 지정은 그대로 둔다.
// 결과에는 행 키와 코드만 싣는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  designationCreateSchema,
  designationGradeSchema,
  designationUpdateSchema,
  PREMIUM_DESIGNATION_CODE,
} from "@winning/shared/premium/designation.js";
import { z } from "zod";
import { ProblemError } from "#api/_lib/hono/problem.js";
import type { Actor } from "#api/_lib/issued-account/types.js";
import {
  designate,
  updateDesignation,
} from "#api/_lib/premium/designationWrites.js";

type Family = z.output<typeof familySchema>;
type Student = Family["students"][number];

interface FamilyOutcome {
  key: string;
  status:
    | "designated"
    | "already_designated"
    | "parent_filled"
    | "not_designated";
  link: "created" | "existing" | "none";
  code?: string;
}

/** contractParentId 는 지정에 적을 학부모다. code 가 있으면 지정하지 않는다. */
interface LinkState {
  link: FamilyOutcome["link"];
  contractParentId: string | null;
  code?: string;
}

export const familySchema = z.object({
  /** 명단에 학부모가 없으면 null. 발급하지 못한 학부모는 profileId 가 null. */
  parent: z
    .object({ key: z.string().min(1), profileId: z.guid().nullable() })
    .nullable(),
  students: z.array(
    z.object({
      key: z.string().min(1),
      profileId: z.guid().nullable(),
      tenantId: z.guid(),
      classId: z.guid(),
      grade: designationGradeSchema,
      startDate: z.iso.date(),
      endDate: z.iso.date(),
      /** 명단의 본인 번호, 없으면 학부모 번호. 회원 정보에 번호가 하나도 없을 때 지정에만 쓴다. */
      rosterPhone: z.string().nullable(),
    }),
  ),
});

const refused = (code: string): LinkState => ({
  link: "none",
  contractParentId: null,
  code,
});

async function approvedParent(admin: SupabaseClient, studentId: string) {
  const { data, error } = await admin
    .from("parent_child_links")
    .select("parent_id")
    .eq("student_id", studentId)
    .eq("status", "approved")
    .maybeSingle();
  return {
    error,
    parentId: (data as { parent_id: string } | null)?.parent_id ?? null,
  };
}

async function ensureLink(
  admin: SupabaseClient,
  parent: Family["parent"],
  studentId: string,
): Promise<LinkState> {
  const current = await approvedParent(admin, studentId);
  if (current.error) return refused("LINK_FAILED");
  const existing = (parentId: string): LinkState => {
    if (!parent) return { link: "existing", contractParentId: null };
    return parentId === parent.profileId
      ? { link: "existing", contractParentId: parentId }
      : refused("OTHER_PARENT");
  };
  if (current.parentId) return existing(current.parentId);
  if (!parent) return { link: "none", contractParentId: null };
  if (!parent.profileId) return refused("PARENT_NOT_LINKED");

  const { error } = await admin.from("parent_child_links").insert({
    parent_id: parent.profileId,
    student_id: studentId,
    status: "approved",
    responded_at: new Date().toISOString(),
  });
  if (!error) return { link: "created", contractParentId: parent.profileId };
  // 그사이 연결됐거나 답만 잃었을 수 있다. 학생마다 승인 연결은 하나다(유일 인덱스).
  const after = await approvedParent(admin, studentId);
  return after.parentId ? existing(after.parentId) : refused("LINK_FAILED");
}

const problemCode = (error: unknown, fallback: string): string =>
  (error instanceof ProblemError && error.code) || fallback;

/** 이미 지정된 학생의 계약 학부모가 비어 있으면 채운다. 다른 값은 저장된 그대로 보낸다. */
async function fillContractParent(
  admin: SupabaseClient,
  actor: Actor,
  studentId: string,
  contractParentId: string,
): Promise<Pick<FamilyOutcome, "status" | "code">> {
  const unfilled = (code: string) =>
    ({ status: "already_designated", code }) as const;
  const { data, error } = await admin
    .from("premium_designations")
    .select(
      "id, version, start_date, end_date, time_zone, phone, birth_date, contract_parent_id, under14_consent, parent_share_consent",
    )
    .eq("student_id", studentId)
    .is("released_at", null)
    .maybeSingle();
  if (error || !data) return unfilled("PARENT_FILL_FAILED");
  if (data.contract_parent_id) return { status: "already_designated" };

  const input = designationUpdateSchema.safeParse({
    version: data.version,
    startDate: data.start_date,
    endDate: data.end_date,
    timeZone: data.time_zone,
    phone: data.phone,
    birthDate: data.birth_date,
    contractParentId,
    under14Consent: data.under14_consent,
    parentShareConsent: data.parent_share_consent,
  });
  if (!input.success) return unfilled("PARENT_FILL_FAILED");
  try {
    await updateDesignation(admin, actor, data.id, input.data);
  } catch (caught) {
    return unfilled(problemCode(caught, "PARENT_FILL_FAILED"));
  }
  return { status: "parent_filled" };
}

async function designateStudent(
  admin: SupabaseClient,
  actor: Actor,
  student: Student,
  studentId: string,
  contractParentId: string | null,
): Promise<Pick<FamilyOutcome, "status" | "code">> {
  const failed = (code: string) =>
    ({ status: "not_designated", code }) as const;
  const [profile, tenant] = await Promise.all([
    admin
      .from("profiles")
      .select("phone, guardian_phone")
      .eq("id", studentId)
      .maybeSingle(),
    admin
      .from("tenants")
      .select("time_zone")
      .eq("id", student.tenantId)
      .maybeSingle(),
  ]);
  if (profile.error || tenant.error) return failed("DESIGNATION_FAILED");

  const input = designationCreateSchema.safeParse({
    studentId,
    tenantId: student.tenantId,
    classId: student.classId,
    grade: student.grade,
    startDate: student.startDate,
    endDate: student.endDate,
    timeZone: tenant.data?.time_zone,
    // 본인 번호가 없는 학생은 학부모 번호다. 둘 다 없는 기존 회원은 명단 번호다.
    phone:
      profile.data?.phone ||
      profile.data?.guardian_phone ||
      student.rosterPhone,
    birthDate: null,
    contractParentId,
    under14Consent: false,
    parentShareConsent: true,
  });
  if (!input.success) return failed("INVALID_INPUT");
  try {
    await designate(admin, actor, input.data);
  } catch (caught) {
    const code = problemCode(caught, "DESIGNATION_FAILED");
    if (code !== PREMIUM_DESIGNATION_CODE.ALREADY_DESIGNATED) {
      return failed(code);
    }
    return contractParentId
      ? fillContractParent(admin, actor, studentId, contractParentId)
      : { status: "already_designated" };
  }
  return { status: "designated" };
}

export async function linkAndDesignate(
  admin: SupabaseClient,
  actor: Actor,
  input: z.input<typeof familySchema>,
): Promise<FamilyOutcome[]> {
  const { parent, students } = familySchema.parse(input);
  const out: FamilyOutcome[] = [];
  for (const student of students) {
    const { key, profileId } = student;
    if (!profileId) {
      out.push({
        key,
        status: "not_designated",
        link: "none",
        code: "NOT_ISSUED",
      });
      continue;
    }
    const state = await ensureLink(admin, parent, profileId);
    if (state.code) {
      out.push({
        key,
        status: "not_designated",
        link: state.link,
        code: state.code,
      });
      continue;
    }
    const done = await designateStudent(
      admin,
      actor,
      student,
      profileId,
      state.contractParentId,
    );
    out.push({ key, link: state.link, ...done });
  }
  return out;
}
