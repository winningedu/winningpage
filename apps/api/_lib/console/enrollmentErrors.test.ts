// 학적 RPC 에러 코드를 코드가 붙은 HTTP 에러로 바꾸는 규칙 검증.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";

const SLOT = { grade: "고2", className: "3", number: 7 };

// 가림은 사이트가 정한다. 가린 이름 검증은 스쿨멘토로 고정한다.
beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

// ProblemError 를 옛 테스트가 읽던 모양(error 안의 code, message, 점유 정보는 최상위)으로 푼다.
function run(
  error: { code?: string; details?: string | null } | null,
  slot?: {
    grade: string | null;
    className: string | null;
    number: number | null;
  },
  maskName = false,
) {
  const problem = enrollmentRpcProblem(error, slot && { slot, maskName });
  return {
    handled: problem !== undefined,
    status: problem?.status ?? 0,
    body: problem && {
      error: { code: problem.code, message: problem.message },
      ...problem.extra,
    },
  };
}

const body = (code: string, message: string) => ({ error: { code, message } });

describe("enrollmentRpcProblem", () => {
  test.each([
    ["WC196", 409, "PREMIUM_DESIGNATED", "지정을 먼저 해제하세요"],
    [
      "WC197",
      409,
      "PREMIUM_TENANT_ONLY",
      "프리미엄 기관에는 지정으로만 들어갈 수 있어요.",
    ],
    [
      "WC198",
      403,
      "PREMIUM_CLASS_REQUEST",
      "위닝에듀 프리미엄 회원은 반 변경을 신청할 수 없어요.",
    ],
    ["WC077", 409, "NUMBER_TAKEN", "이미 사용 중인 번호예요."],
    [
      "WC078",
      409,
      "VERSION_CONFLICT",
      "다른 분이 먼저 바꿨어요. 새로 고침해 주세요.",
    ],
    ["WC079", 409, "ALREADY_ASSIGNED", "이미 반이 정해져 있어요."],
    ["WC080", 400, "GROUP_NOT_REGISTERED", "등록되지 않은 그룹이에요."],
    ["WC081", 404, "NOT_FOUND", "학적을 찾을 수 없어요."],
    ["WC082", 409, "REQUEST_PENDING", "이미 처리 중인 변경 신청이 있어요."],
    [
      "WC083",
      404,
      "REQUEST_NOT_FOUND",
      "신청을 찾을 수 없거나 이미 처리됐어요.",
    ],
    ["WC084", 403, "NOT_APPROVER", "이 신청을 처리할 권한이 없어요."],
    ["WC085", 400, "REJECT_REASON_REQUIRED", "거절 사유를 입력해 주세요."],
    [
      "WC086",
      409,
      "GROUP_HAS_STUDENTS",
      "재학생이 있는 그룹은 삭제할 수 없어요.",
    ],
    ["WC087", 404, "NOT_FOUND", "그룹을 찾을 수 없어요."],
    [
      "40001",
      409,
      "SCHOOL_YEAR_CHANGED",
      "학년도가 바뀌었어요. 명단을 다시 미리보기해 주세요.",
    ],
    [
      "40P01",
      409,
      "TRY_AGAIN",
      "다른 작업과 겹쳤어요. 잠시 뒤 다시 시도해 주세요.",
    ],
    [
      "55P03",
      409,
      "TRY_AGAIN",
      "다른 작업이 끝나길 기다리다 멈췄어요. 잠시 뒤 다시 시도해 주세요.",
    ],
    [
      "57014",
      409,
      "TRY_AGAIN",
      "다른 작업이 끝나길 기다리다 멈췄어요. 잠시 뒤 다시 시도해 주세요.",
    ],
    [
      "WC105",
      409,
      "MIXED_CLASS_NAME_TAKEN",
      "같은 이름의 학년 반이 이미 있어요. 반 이름을 바꿔 주세요.",
    ],
    ["WC094", 403, "NOT_STUDENT", "학생 계정만 쓸 수 있어요."],
    ["23503", 400, "INVALID_CLASS", "학년, 반 정보를 확인해 주세요."],
    ["22023", 400, "INVALID_CLASS", "학년, 반 정보를 확인해 주세요."],
    ["23514", 400, "INVALID_CLASS", "학년, 반 정보를 확인해 주세요."],
  ])("%s maps to %i %s", (pgCode, status, code, message) => {
    const result = run({ code: pgCode });
    expect(result).toMatchObject({
      handled: true,
      status,
      body: body(code, message),
    });
  });

  test("WC077 with a slot carries the holder with the real name for a homeroom", () => {
    const result = run({ code: "WC077", details: "홍길동" }, SLOT);
    expect(result).toMatchObject({
      status: 409,
      body: {
        error: { code: "NUMBER_TAKEN" },
        occupant: {
          grade: "고2",
          className: "3",
          number: 7,
          displayName: "홍길동",
        },
      },
    });
    expect(result.body).not.toHaveProperty("studentName");
  });

  test("WC077 masks the holder name for anyone but a homeroom (decision 30)", () => {
    const result = run({ code: "WC077", details: "홍길동" }, SLOT, true);
    expect(result.body).toMatchObject({
      occupant: { displayName: "홍*동" },
    });
  });

  test("WC077 shows the holder real name on the Winning site even when masking is requested", () => {
    vi.stubEnv("SITE", "winning");
    const result = run({ code: "WC077", details: "홍길동" }, SLOT, true);
    expect(result.body).toMatchObject({
      occupant: { displayName: "홍길동" },
    });
  });

  test("WC077 without a holder name has a null displayName", () => {
    const result = run({ code: "WC077", details: "" }, SLOT);
    expect(result.body).toMatchObject({ occupant: { displayName: null } });
  });

  test("WC077 without a slot never leaks the holder name", () => {
    const result = run({ code: "WC077", details: "홍길동" });
    expect(result.body).not.toHaveProperty("occupant");
    expect(result.body).not.toHaveProperty("studentName");
  });

  test("unknown or missing errors are left to the caller", () => {
    expect(run({ code: "XX000" }).handled).toBe(false);
    expect(run(null).handled).toBe(false);
  });
});

describe("enrollmentRpcProblem 오류 객체", () => {
  test("같은 상태와 코드와 문구를 ProblemError 로 낸다", () => {
    const problem = enrollmentRpcProblem({ code: "WC096" });

    expect(problem).toMatchObject({
      status: 409,
      code: "PHONE_TAKEN",
      message:
        "이 기관에 같은 휴대폰 번호로 가입한 계정이 있어요. 선생님께 문의해 주세요.",
    });
  });

  test("WC077 점유 정보는 extra 에 싣고 이름은 가린다", () => {
    const problem = enrollmentRpcProblem(
      { code: "WC077", details: "김하늘" },
      { slot: SLOT, maskName: true },
    );

    expect(problem).toMatchObject({
      code: "NUMBER_TAKEN",
      extra: { occupant: { ...SLOT, displayName: "김*늘" } },
    });
  });

  test("모르는 코드는 undefined 를 돌려준다", () => {
    expect(enrollmentRpcProblem({ code: "XX000" })).toBeUndefined();
  });
});
