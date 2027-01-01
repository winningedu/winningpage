// 기관과 그룹별 반 읽기. 반을 고르는 조건은 지정 함수(fn_premium_designate)와 같다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { query } from "./db.js";
import { CliError } from "./errors.js";

export interface Tenant {
  id: string;
  time_zone: string;
  school_year: number;
  product_kind: string;
}

interface GroupClass {
  id: string;
  grade: string | null;
  teacher: string;
}

/** 그룹 이름마다 담당 선생님이 있는 올해 반. */
export type Groups = Map<string, GroupClass[]>;

export async function loadTenant(
  admin: SupabaseClient,
  name: string,
): Promise<Tenant> {
  const found = await query<Tenant[]>(
    admin
      .from("tenants")
      .select("id, time_zone, school_year, product_kind")
      .eq("name", name),
  );
  const [tenant, second] = found;
  if (!tenant || second) throw new CliError("TENANT_NOT_FOUND");
  return tenant;
}

export async function loadGroups(
  admin: SupabaseClient,
  tenant: Tenant,
): Promise<Groups> {
  const [groups, classes] = await Promise.all([
    query<{ id: string; name: string }[]>(
      admin
        .from("class_groups")
        .select("id, name")
        .eq("tenant_id", tenant.id)
        .is("deleted_at", null),
    ),
    query<{ id: string; group_id: string | null; grade: string | null }[]>(
      admin
        .from("classes")
        .select("id, group_id, grade")
        .eq("tenant_id", tenant.id)
        .eq("school_year", tenant.school_year),
    ),
  ]);
  const assignments = await query<{ class_id: string; teacher_id: string }[]>(
    admin
      .from("teacher_class_assignments")
      .select("class_id, teacher_id")
      .in(
        "class_id",
        classes.map((c) => c.id),
      ),
  );
  const teachers = await query<{ id: string; name: string }[]>(
    admin
      .from("teachers")
      .select("id, name")
      .in(
        "id",
        assignments.map((a) => a.teacher_id),
      )
      .eq("status", "active")
      .is("deleted_at", null),
  );
  return new Map(
    groups.map((group) => [
      group.name.trim(),
      classes
        .filter((c) => c.group_id === group.id)
        .flatMap((c) => {
          const teacher = teachers.find((t) =>
            assignments.some(
              (a) => a.class_id === c.id && a.teacher_id === t.id,
            ),
          );
          return teacher
            ? [{ id: c.id, grade: c.grade, teacher: teacher.name }]
            : [];
        }),
    ]),
  );
}
