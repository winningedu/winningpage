// 프리미엄 지정 DB 함수의 오류를 본사 화면 응답으로 바꾼다. 코드는 supabase/migrations 의 premium_assign 이 정한다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { PREMIUM_DESIGNATION_CODE as CODE } from "@winning/shared/premium/designation.js";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

export interface RpcError {
  code?: string;
  message: string;
}

type Mapped = readonly [status: number, code: string, message: string];

const PARENT_NOT_LINKED: Mapped = [
  409,
  CODE.PARENT_NOT_LINKED,
  "승인된 연결이 있는 학부모만 계약 학부모로 정할 수 있습니다.",
];
const PHONE_TAKEN: Mapped = [
  409,
  "PHONE_TAKEN",
  "프리미엄 기관에 같은 휴대폰 번호의 계정이 있습니다.",
];

// WC190 과 WC191 은 한 코드에 뜻이 여럿이라 DB 함수가 낸 message 로 가른다.
const BY_MESSAGE: Record<string, Mapped> = {
  premium_invalid_input: [
    400,
    CODE.INVALID_INPUT,
    "시작일, 종료일, 시간대, 휴대폰을 확인해 주십시오.",
  ],
  premium_inactive_account: [409, CODE.INACTIVE_ACCOUNT, "탈퇴한 계정입니다."],
  premium_parent_not_linked: PARENT_NOT_LINKED,
  premium_tenant_invalid: [
    400,
    CODE.TENANT_INVALID,
    "프리미엄 기관을 골라 주십시오.",
  ],
  premium_class_invalid: [
    400,
    CODE.CLASS_INVALID,
    "담당 선생님이 있고 학년이 맞는 올해 반을 골라 주십시오.",
  ],
};

const BY_CODE: Record<string, Mapped> = {
  P0002: [404, PROBLEM_CODE.NOT_FOUND, "지정 기록을 찾을 수 없습니다."],
  WC094: [400, "NOT_STUDENT", "학생 계정만 지정할 수 있습니다."],
  WC192: [409, CODE.ALREADY_DESIGNATED, "이미 지정된 학생입니다."],
  WC193: [400, CODE.GRADE_NOT_ALLOWED, "학년을 골라 주십시오."],
  WC194: [
    409,
    CODE.VERSION_CONFLICT,
    "다른 사람이 먼저 바꿨습니다. 새로 고친 뒤 다시 시도해 주십시오.",
  ],
  WC195: [
    409,
    CODE.CHANGE_NOT_ALLOWED,
    "지금은 바꿀 수 없는 항목입니다. 지정 상태와 날짜를 확인해 주십시오.",
  ],
  WC100: [
    409,
    CODE.GRADUATED_THIS_YEAR,
    "옛 기관에 올해 졸업 기록이 남아 있어 프리미엄 기관의 학년도를 넘긴 뒤 지정할 수 있습니다",
  ],
  WC077: [409, "NUMBER_TAKEN", "이 반에서 이미 다른 학생이 쓰는 번호입니다."],
  WC080: [400, "GROUP_NOT_REGISTERED", "등록되지 않은 그룹입니다."],
  WC096: PHONE_TAKEN,
  "23505": PHONE_TAKEN,
};

/** 모르는 코드는 그대로 던져 500 이 되게 한다. */
export function designationProblem(error: RpcError): Error {
  const code = error.code ?? "";
  // 지정이 학부모 탈퇴와 겹치면 지정 기록의 외래키가 깨진다.
  const mapped =
    code === "23503" &&
    error.message.includes("premium_designations_contract_parent_id_fkey")
      ? PARENT_NOT_LINKED
      : (BY_MESSAGE[error.message] ?? BY_CODE[code]);
  if (mapped) {
    const [status, problem, message] = mapped;
    return new ProblemError(status, message, problem);
  }
  return (
    enrollmentRpcProblem(error) ??
    new Error(`premium designation rpc failed: ${code} ${error.message}`)
  );
}

const RESTORE_REASONS: Record<string, string> = {
  WC197: "이전 소속이 프리미엄 기관이라 되돌리지 못했습니다.",
  WC077: "이전 번호를 다른 학생이 쓰고 있어 되돌리지 못했습니다.",
  WC080: "이전 그룹이 등록되어 있지 않아 되돌리지 못했습니다.",
  WC096: "이전 기관에 같은 휴대폰 번호의 계정이 있어 되돌리지 못했습니다.",
  WC100: "이전 기관에 올해 졸업 기록이 남아 있어 되돌리지 못했습니다.",
  "23505": "이전 기관에 같은 휴대폰 번호의 계정이 있어 되돌리지 못했습니다.",
};

/** 해제가 남긴 restore_error 코드의 이유 문구. 되돌리기가 거절되지 않았으면 null 이다. */
export function restoreReason(code: string | null | undefined): string | null {
  if (!code) return null;
  return RESTORE_REASONS[code] ?? "이전 소속으로 되돌리지 못했습니다.";
}
