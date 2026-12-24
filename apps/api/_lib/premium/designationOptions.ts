// 지정 화면의 고를 거리: 학생 검색, 승인 연결 학부모, 프리미엄 기관의 반.

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  DesignationClassList,
  DesignationParentList,
  DesignationStudentList,
} from "@winning/shared/premium/designation.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";
import { mustRead } from "#api/_lib/db/must.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { maskMember } from "#api/_lib/members/mask.js";
import { ACTIVE } from "#api/_lib/premium/designations.js";

interface Student {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  student_profiles: { grade: string | null } | null;
}

interface Parent {
  id: string;
  name: string | null;
  phone: string | null;
}

interface Tenant {
  id: string;
  name: string;
  school_year: number;
}

interface Class {
  id: string;
  tenant_id: string;
  name: string;
  grade: string | null;
  group: { name: string } | null;
}

const STUDENT_LIMIT = 20;

export async function searchStudents(
  db: SupabaseClient,
  keyword: string,
): Promise<DesignationStudentList> {
  const filter = keywordOr(keyword, { text: ["name"], phone: "phone" });
  if (!filter) return { items: [], total: 0 };
  const { items, total } = await readPage<Student>(
    (from, to) =>
      db
        .from("profiles")
        .select(
          "id, name, phone, email, student_profiles!student_profiles_profile_id_fkey(grade)",
          { count: "exact" },
        )
        .eq("member_type", "student")
        .or(ACTIVE)
        .or(filter)
        .order("name")
        .order("id")
        .range(from, to),
    1,
    STUDENT_LIMIT,
    "premium student search",
  );
  return {
    total,
    items: items.map(({ student_profiles, ...row }) => ({
      ...maskMember(row),
      grade: student_profiles?.grade ?? null,
    })),
  };
}

export async function readParents(
  db: SupabaseClient,
  studentId: string,
): Promise<DesignationParentList> {
  const links = await mustRead<{ parent_id: string }[]>(
    db
      .from("parent_child_links")
      .select("parent_id")
      .eq("student_id", studentId)
      .eq("status", "approved"),
    "premium parent links",
  );
  if (links.length === 0) return { items: [], total: 0 };
  const parents = await mustRead<Parent[]>(
    db
      .from("profiles")
      .select("id, name, phone")
      .in(
        "id",
        links.map((link) => link.parent_id),
      )
      .or(ACTIVE)
      .order("name")
      .order("id"),
    "premium parents",
  );
  return { items: parents.map(maskMember), total: parents.length };
}

/** fn_premium_designate 가 받는 반과 같은 조건: 그 기관의 올해 반, 지우지 않은 그룹, 담당 선생님 있음. */
export async function readClasses(
  db: SupabaseClient,
): Promise<DesignationClassList> {
  const tenants = await mustRead<Tenant[]>(
    db
      .from("tenants")
      .select("id, name, school_year")
      .eq("product_kind", "프리미엄")
      .order("name")
      .order("id"),
    "premium tenants",
  );
  if (tenants.length === 0) return { items: [], total: 0 };
  const classes = await mustRead<Class[]>(
    db
      .from("classes")
      .select(
        "id, tenant_id, name, grade, group:class_groups(name), " +
          "teacher_class_assignments!inner(teachers!inner(id))",
      )
      .or(
        tenants
          .map(
            (t) => `and(tenant_id.eq.${t.id},school_year.eq.${t.school_year})`,
          )
          .join(","),
      )
      .eq("teacher_class_assignments.teachers.status", "active")
      .is("teacher_class_assignments.teachers.deleted_at", null)
      // 지운 그룹은 group 이 null 이 되고, 그때 group_id 가 있는 반은 빠진다.
      .is("group.deleted_at", null)
      .or("group_id.is.null,group.not.is.null")
      .order("grade")
      .order("name")
      .order("id"),
    "premium classes",
  );
  const items = tenants.flatMap((tenant) =>
    classes
      .filter((c) => c.tenant_id === tenant.id)
      .map((c) => ({
        tenantId: tenant.id,
        tenantName: tenant.name,
        classId: c.id,
        className: c.name,
        groupName: c.group?.name ?? null,
        grade: c.grade,
      })),
  );
  return { items, total: items.length };
}
