// 옵션 상담 요청(RPT-004, P14)을 받을 수 있는지. 학년은 프리미엄 기관의 지금 학년도 학적에서 읽는다.

import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import type { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { mustRead } from "#api/_lib/db/must.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import type { Db } from "#api/_lib/types.js";

interface OpenDesignation {
  tenant_id: string;
  tenant: { school_year: number };
}

const rejected = (message: string) =>
  new ProblemError(409, message, PREMIUM_ACCESS_CODE.CONSULT_REJECTED);

/** premiumMember() 뒤에서만 부른다. 열린 지정이 없으면 던진다. */
export async function assertOptionRequestable(
  db: Db,
  studentId: string,
  option: (typeof PREMIUM_ITEMS)[number],
): Promise<void> {
  const designation = await mustRead<OpenDesignation | null>(
    db
      .from("premium_designations")
      .select(
        "tenant_id, tenant:tenants!premium_designations_tenant_id_fkey(school_year)",
      )
      .eq("student_id", studentId)
      .is("released_at", null)
      .maybeSingle(),
    "premium open designation",
  );
  if (!designation) throw new Error(`premium open designation: ${studentId}`);
  const { tenant_id, tenant } = designation;
  const registered = await mustRead<{ id: string } | null>(
    db
      .from("premium_rounds")
      .select("id")
      .eq("student_id", studentId)
      .eq("school_year", tenant.school_year)
      .eq("item", option.item)
      .eq("status", "등록")
      .maybeSingle(),
    "premium option registration",
  );
  if (registered) throw rejected("이미 신청한 서비스예요.");
  if (!option.grade3Only) return;
  const enrollment = await mustRead<{ grade: string | null } | null>(
    db
      .from("student_enrollments")
      .select("grade")
      .eq("student_id", studentId)
      .eq("tenant_id", tenant_id)
      .eq("school_year", tenant.school_year)
      .eq("status", "active")
      .maybeSingle(),
    "premium option enrollment",
  );
  if (enrollment?.grade !== "고3") {
    throw rejected("고3 학생만 신청할 수 있는 서비스예요.");
  }
}
