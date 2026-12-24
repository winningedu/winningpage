// 본사 지정 목록과 상세. 탈퇴(익명화) 계정은 DB 조건으로 뺀다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { DEFAULT_PAGE_SIZE } from "@winning/shared/common/pagination.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type {
  DesignationContact,
  DesignationDetail,
  DesignationList,
} from "@winning/shared/premium/designation.js";
import { mustRead } from "#api/_lib/db/must.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { maskMember } from "#api/_lib/members/mask.js";
import { restoreReason } from "#api/_lib/premium/designationErrors.js";

type Designation = Pick<
  Tables<"premium_designations">,
  | "id"
  | "student_id"
  | "tenant_id"
  | "start_date"
  | "end_date"
  | "time_zone"
  | "released_at"
  | "version"
  | "prev_tenant_id"
>;

interface DesignationRecord extends Designation {
  student: { name: string | null; tenant_id: string | null };
  tenant: { name: string };
}

interface DesignationDetailRecord extends DesignationRecord {
  phone: string | null;
  birth_date: string | null;
  under14_consent: boolean;
  parent_share_consent: boolean;
  parent: { id: string; name: string | null; is_active: boolean | null } | null;
}

interface History {
  id: string;
  student_id: string;
  released_at: string | null;
}

interface ReleaseLog {
  meta: {
    designation_id?: string;
    after?: { restore_error?: string | null };
  };
}

interface Enrollment {
  student_id: string;
  tenant_id: string;
  school_year: number;
  tenant: { school_year: number };
}

// 활성 회원: is_active 가 false 가 아닌 행.
export const ACTIVE = "is_active.is.null,is_active.eq.true";

const COLUMNS =
  "id, student_id, tenant_id, start_date, end_date, time_zone, released_at, version, prev_tenant_id, " +
  "student:profiles!premium_designations_student_id_fkey!inner(name, tenant_id), " +
  "tenant:tenants!premium_designations_tenant_id_fkey(name)";

/** 학생마다 열린 지정 없이 가장 늦게 해제된 기록의 id. 표시는 그 기록에만 붙는다. */
async function latestReleased(db: SupabaseClient, studentIds: string[]) {
  const history = await mustRead<History[]>(
    db
      .from("premium_designations")
      .select("id, student_id, released_at")
      .in("student_id", studentIds)
      .order("released_at", { ascending: false, nullsFirst: true }),
    "premium designation history",
  );
  const first = new Map<string, History>();
  for (const row of history) {
    if (!first.has(row.student_id)) first.set(row.student_id, row);
  }
  return new Set(
    [...first.values()].flatMap((row) => (row.released_at ? [row.id] : [])),
  );
}

/** 해제된 행의 "소속 정리 필요"와 "반 배정 필요". 읽는 양은 한 쪽의 학생 수로 묶인다. */
async function releaseFlags(db: SupabaseClient, rows: DesignationRecord[]) {
  const flags = new Map<
    string,
    {
      needsCleanup: boolean;
      restoreReason: string | null;
      classNeeded: boolean;
    }
  >();
  const released = rows.filter((row) => row.released_at);
  if (released.length === 0) return flags;
  const studentIds = [...new Set(released.map((row) => row.student_id))];
  const [latest, logs, enrollments] = await Promise.all([
    latestReleased(db, studentIds),
    mustRead<ReleaseLog[]>(
      db
        .from("admin_access_logs")
        .select("meta")
        .eq("resource_key", "premiumDesignations")
        .eq("action", "premium_release")
        .in("target_id", studentIds),
      "premium release logs",
    ),
    mustRead<Enrollment[]>(
      db
        .from("student_enrollments")
        .select(
          "student_id, tenant_id, school_year, tenant:tenants(school_year)",
        )
        .in("student_id", studentIds)
        .eq("status", "active")
        .not("class_id", "is", null),
      "premium released enrollments",
    ),
  ]);
  for (const row of released) {
    if (!latest.has(row.id)) continue;
    const tenantId = row.student.tenant_id;
    const needsCleanup = tenantId === row.tenant_id;
    const log = logs.find((item) => item.meta.designation_id === row.id);
    flags.set(row.id, {
      needsCleanup,
      restoreReason: needsCleanup
        ? restoreReason(log?.meta.after?.restore_error)
        : null,
      classNeeded:
        !needsCleanup &&
        row.prev_tenant_id !== null &&
        tenantId === row.prev_tenant_id &&
        !enrollments.some(
          (e) =>
            e.student_id === row.student_id &&
            e.tenant_id === tenantId &&
            e.school_year === e.tenant.school_year,
        ),
    });
  }
  return flags;
}

function toItem(
  row: DesignationRecord,
  flags: Awaited<ReturnType<typeof releaseFlags>>,
): DesignationList["items"][number] {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student.name,
    tenantName: row.tenant.name,
    startDate: row.start_date,
    endDate: row.end_date,
    timeZone: row.time_zone,
    releasedAt: row.released_at
      ? new Date(row.released_at).toISOString()
      : null,
    version: row.version,
    ...(flags.get(row.id) ?? {
      needsCleanup: false,
      restoreReason: null,
      classNeeded: false,
    }),
  };
}

export async function readDesignations(
  db: SupabaseClient,
  page: number,
): Promise<DesignationList> {
  const { items, total } = await readPage<DesignationRecord>(
    (from, to) =>
      db
        .from("premium_designations")
        .select(COLUMNS, { count: "exact" })
        .or(ACTIVE, { referencedTable: "student" })
        .order("released_at", { ascending: false, nullsFirst: true })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    page,
    DEFAULT_PAGE_SIZE,
    "premium designations",
  );
  const flags = await releaseFlags(db, items);
  return { total, items: items.map((row) => toItem(row, flags)) };
}

const DETAIL_COLUMNS =
  COLUMNS +
  ", phone, birth_date, under14_consent, parent_share_consent, " +
  "parent:profiles!premium_designations_contract_parent_id_fkey(id, name, is_active)";

const notFound = () =>
  new ProblemError(
    404,
    "지정 기록을 찾을 수 없습니다.",
    PROBLEM_CODE.NOT_FOUND,
  );

/** 탈퇴한 학생의 기록은 없는 것으로 본다. */
async function readOne<Item>(db: SupabaseClient, id: string, columns: string) {
  const row = await mustRead<Item | null>(
    db
      .from("premium_designations")
      .select(columns)
      .eq("id", id)
      .or(ACTIVE, { referencedTable: "student" })
      .maybeSingle(),
    "premium designation",
  );
  if (!row) throw notFound();
  return row;
}

export async function readDesignation(
  db: SupabaseClient,
  id: string,
): Promise<DesignationDetail> {
  const row = await readOne<DesignationDetailRecord>(db, id, DETAIL_COLUMNS);
  const parent = row.parent?.is_active === false ? null : row.parent;
  return {
    ...toItem(row, await releaseFlags(db, [row])),
    phone: maskMember({ phone: row.phone }).phone,
    birthDate: row.birth_date,
    under14Consent: row.under14_consent,
    parentShareConsent: row.parent_share_consent,
    contractParent: parent ? { id: parent.id, name: parent.name } : null,
  };
}

export async function readDesignationContact(
  db: SupabaseClient,
  id: string,
): Promise<{ studentId: string; phone: DesignationContact["phone"] }> {
  const row = await readOne<DesignationContact & { student_id: string }>(
    db,
    id,
    "student_id, phone, student:profiles!premium_designations_student_id_fkey!inner(id)",
  );
  return { studentId: row.student_id, phone: row.phone };
}
