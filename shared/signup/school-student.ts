// 스쿨멘토 학생 가입 확정 계약. POST /api/signup/school-student 의 요청, 응답 스키마와 도메인 오류 코드.
// 이메일은 본문이 아니라 토큰의 Auth 사용자에서 온다. 선택 칸은 키가 없거나 null 이어도 같다.
// 소속코드는 null("기타")과 빈 값을 구분해야 해서 키가 있어야 한다. 모르는 키는 버린다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type SchoolSignupBody = z.input<typeof schoolStudentBody>;

export const SCHOOL_SIGNUP_ERROR = {
  /** 칸 오류. 칸 이름은 problem 확장 멤버 field 다. */
  VALIDATION: "VALIDATION",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  CLASS_REQUIRED: "CLASS_REQUIRED",
  CLASS_INVALID: "CLASS_INVALID",
} as const;

const MAX_TEXT_LENGTH = 100;
const MAX_NUMBER = 32767; // smallint
const INVALID = "입력한 내용을 확인해 주세요.";

/** 하이픈, 공백, 국가번호를 걷어 숫자만 남긴다(+82 10 1234 5678 은 01012345678). */
function digitsOnly(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  return digits.startsWith("82") ? `0${digits.slice(2)}` : digits;
}

/** 없거나 null 이거나 빈 문자열이면 null, 아니면 숫자만 남긴 국내 휴대폰 번호. */
const optionalMobile = z
  .union([z.string(), z.null()])
  .optional()
  .transform((raw) => (raw ? digitsOnly(raw) : null))
  .refine((phone) => phone === null || /^01[016789][0-9]{7,8}$/.test(phone), {
    error: INVALID,
  });

const optionalText = z
  .string({ error: INVALID })
  .trim()
  .max(MAX_TEXT_LENGTH, INVALID)
  .transform((text) => (text === "" ? null : text))
  .nullish()
  .transform((text) => text ?? null);

const requiredText = z
  .string({ error: INVALID })
  .trim()
  .min(1, INVALID)
  .max(MAX_TEXT_LENGTH, INVALID);

const isoDate = z.string({ error: INVALID }).refine(
  (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value // tz-literal-ok: Date.UTC 로 만든 날짜를 되돌려 YYYY-MM-DD 실존 여부만 본다(시간대 무관)
    );
  },
  { error: INVALID },
);

/** 필수 동의. true 가 아니면 거절한다. */
const mustBeTrue = z
  .boolean({ error: INVALID })
  .refine((value) => value, INVALID)
  .transform((): true => true);

/** true 만 true 로 읽는다. 그 밖의 값은 false. */
const flag = z.unknown().transform((value) => value === true);

export const schoolStudentBody = z
  .object({
    name: requiredText,
    /** 숫자만. 14세 미만은 본인 번호가 선택이라 없을 수 있다. */
    phone: optionalMobile,
    identityRequestId: optionalText,
    /** 14세 미만은 본인확인(PASS)이 정본이라 없을 수 있다(그때는 identityRequestId 가 있다). */
    birthDate: isoDate.nullish().transform((value) => value ?? null),
    gender: z
      .string({ error: INVALID })
      .refine((value) => value === "남" || value === "여", INVALID)
      .nullish()
      .transform((value) => value ?? null),
    /** null 이면 기타(소속 없음). */
    tenantCode: z.string({ error: INVALID }).trim().min(1, INVALID).nullable(),
    grade: requiredText,
    groupName: optionalText,
    className: optionalText,
    number: z
      .number({ error: INVALID })
      .int(INVALID)
      .min(1, INVALID)
      .max(MAX_NUMBER, INVALID)
      .nullish()
      .transform((value) => value ?? null),
    guardianName: optionalText,
    guardianPhone: optionalMobile,
    guardianRelation: optionalText,
    guardianConsent: flag,
    agreeService: mustBeTrue,
    agreePrivacy: mustBeTrue,
    agreeMarketing: flag,
    /** 학생 가입약관 4-2 선택 개인정보(privacy_additional). */
    agreePrivacyAdditional: flag,
  })
  .superRefine((value, context) => {
    // 본인확인(14세 미만)이 없으면 생년월일과 성별이 정본이라 필수다.
    if (value.identityRequestId) return;
    for (const field of ["birthDate", "gender"] as const) {
      if (value[field] === null) {
        context.addIssue({ code: "custom", path: [field], message: INVALID });
      }
    }
  });

export const schoolStudentResponseSchema = z.looseObject({
  linkCode: z.string().nullable(),
  tenantName: z.string().nullable(),
});
