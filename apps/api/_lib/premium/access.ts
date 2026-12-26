// 프리미엄 회원 판정. 이용 기간은 DB 함수 fn_premium_in_period 하나가 정하고 앱에서 날짜를 다시 계산하지 않는다.
// 읽기에 실패하면 던진다(5xx, 통과시키지 않는다).

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_ACCESS_CODE,
  type PremiumAccess,
} from "@winning/shared/premium/access.js";
import { mustRead } from "#api/_lib/db/must.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { notFound, ProblemError } from "#api/_lib/hono/problem.js";
import type { Db } from "#api/_lib/types.js";

interface Profile {
  member_type: string | null;
  tenant_id: string | null;
  tenants?: { product_kind: string } | null;
}

interface Designation {
  student_id: string;
  tenant_id: string;
  start_date: string;
  time_zone: string;
}

const COLUMNS = "student_id, tenant_id, start_date, time_zone";

const verdict = (
  status: PremiumAccess["status"],
  rest: Partial<PremiumAccess> = {},
): PremiumAccess => ({
  status,
  startDate: null,
  canRequestConsult: false,
  ...rest,
});

async function judgeStudent(
  db: Db,
  designation: Designation,
): Promise<PremiumAccess> {
  const inPeriod = await mustRead<boolean>(
    db.rpc("fn_premium_in_period", { p_student: designation.student_id }),
    "fn_premium_in_period",
  );
  if (inPeriod === true) {
    return verdict("member", { canRequestConsult: true });
  }
  // 기간 밖이면 안내 화면을 고르려고 지정 시간대의 오늘을 DB 에 묻는다.
  const today = await mustRead<string>(
    db.rpc("fn_local_date", {
      p_ts: new Date().toISOString(),
      p_tz: designation.time_zone,
    }),
    "fn_local_date",
  );
  return today < designation.start_date
    ? verdict("not_started", { startDate: designation.start_date })
    : verdict("ended", { canRequestConsult: true });
}

// 열린 지정의 기관과 학생의 지금 소속이 다르면 회원이 아니다(COM-002).
async function judgeDesignation(
  db: Db,
  designation: Designation,
  studentTenantId: string | null | undefined,
): Promise<PremiumAccess> {
  if (studentTenantId !== designation.tenant_id) return verdict("not_member");
  return judgeStudent(db, designation);
}

// 자녀가 여럿이면 가장 열린 판정을 쓴다.
const PARENT_PRIORITY = ["member", "not_started", "ended"] as const;

/** 계약 학부모의 자녀마다 판정 하나. 연결이 승인되지 않았으면 회원이 아니다. */
async function judgeContractChildren(
  db: Db,
  parentId: string,
  childId?: string,
): Promise<{ studentId: string; access: PremiumAccess }[]> {
  const contracts = db
    .from("premium_designations")
    .select(COLUMNS)
    .eq("contract_parent_id", parentId)
    .is("released_at", null);
  const designations = await mustRead<Designation[]>(
    childId ? contracts.eq("student_id", childId) : contracts,
    "premium contract designations",
  );
  return Promise.all(
    designations.map(async (designation) => {
      const studentId = designation.student_id;
      const [linked, child] = await Promise.all([
        isParentOfChild(db, parentId, studentId),
        readProfile(db, studentId),
      ]);
      const access = linked
        ? await judgeDesignation(db, designation, child?.tenant_id)
        : verdict("not_member");
      return { studentId, access };
    }),
  );
}

/** 지금 학부모가 자료를 볼 수 있는 계약 자녀의 id. */
export async function listContractChildren(
  db: Db,
  parentId: string,
): Promise<string[]> {
  const children = await judgeContractChildren(db, parentId);
  return children
    .filter(({ access }) => access.status === "member")
    .map(({ studentId }) => studentId);
}

async function judgeContractParent(
  db: Db,
  parentId: string,
  childId?: string,
): Promise<PremiumAccess> {
  const children = await judgeContractChildren(db, parentId, childId);
  const verdicts = children.map(({ access }) => access);
  const best = PARENT_PRIORITY.map((status) =>
    verdicts.find((v) => v.status === status),
  ).find((v) => v !== undefined);
  // 재등록 상담 요청은 학생만 한다(COM-009).
  return best ? { ...best, canRequestConsult: false } : verdict("not_member");
}

function readProfile(db: Db, id: string): Promise<Profile | null> {
  return mustRead<Profile | null>(
    db
      .from("profiles")
      .select(
        "member_type, tenant_id, tenants!profiles_tenant_id_fkey(product_kind)",
      )
      .eq("id", id)
      .maybeSingle(),
    "premium profile",
  );
}

export async function readPremiumAccess(
  db: Db,
  userId: string,
): Promise<PremiumAccess> {
  const profile = await readProfile(db, userId);
  // 프리미엄 기관의 선생님(컨설턴트)과 학교 관리자는 콘솔을 쓴다(COM-002).
  if (profile?.member_type === "teacher") {
    return verdict(
      profile.tenants?.product_kind === "프리미엄" ? "console" : "not_member",
    );
  }
  if (profile?.member_type === "parent") return judgeContractParent(db, userId);
  const designation = await mustRead<Designation | null>(
    db
      .from("premium_designations")
      .select(COLUMNS)
      .eq("student_id", userId)
      .is("released_at", null)
      .maybeSingle(),
    "premium designation",
  );
  return designation
    ? judgeDesignation(db, designation, profile?.tenant_id)
    : verdict("not_member");
}

const BLOCKED = {
  not_started: ["아직 이용 기간 전이에요.", PREMIUM_ACCESS_CODE.NOT_STARTED],
  ended: ["이용 기간이 끝난 계정이에요.", PREMIUM_ACCESS_CODE.ENDED],
} as const;

const blocked = (status: PremiumAccess["status"]) => {
  const [message, code] =
    status === "not_started" || status === "ended"
      ? BLOCKED[status]
      : ["프리미엄 회원 전용이에요.", PREMIUM_ACCESS_CODE.NOT_MEMBER];
  return new ProblemError(403, message, code);
};

/**
 * premiumMember() 뒤에서 누구의 자료를 읽는지 정한다. 학생은 자기 것만, 학부모는 계약 자녀 것만이고
 * 그 밖의 학생 id 는 없는 것처럼 404 다. parentId 가 있으면 부르는 쪽이 열람 동의를 더 본다.
 */
export async function readViewedStudent(
  db: Db,
  userId: string,
  studentId: string | undefined,
): Promise<{ studentId: string; parentId: string | null }> {
  const profile = await readProfile(db, userId);
  if (profile?.member_type !== "parent") {
    if (studentId && studentId !== userId) throw notFound("자료");
    return { studentId: userId, parentId: null };
  }
  if (!studentId) {
    throw new ProblemError(
      400,
      "자녀를 골라 주세요.",
      PROBLEM_CODE.VALIDATION_FAILED,
    );
  }
  const { status } = await judgeContractParent(db, userId, studentId);
  if (status === "not_member") throw notFound("자료");
  if (status !== "member") throw blocked(status);
  return { studentId, parentId: userId };
}

/**
 * 프리미엄 전용 경로의 문. user() 뒤에 둔다. 기본은 회원만 통과한다.
 * consultRequest 는 상담 요청 경로 하나만 쓴다: 종료 뒤의 학생이 통과하는 유일한 예외다(COM-009).
 * console 은 알림함이 쓴다: 컨설턴트도 자기 알림을 본다(NOTI-007).
 */
export const premiumMember = (
  options: { consultRequest?: boolean; console?: boolean } = {},
) =>
  userFactory.createMiddleware(async (c, next) => {
    const access = await readPremiumAccess(c.var.supabaseAdmin, c.var.user.id);
    const allowed = options.consultRequest
      ? access.canRequestConsult
      : access.status === "member" ||
        (!!options.console && access.status === "console");
    if (!allowed) throw blocked(access.status);
    await next();
  });
