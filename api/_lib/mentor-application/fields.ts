// 멘토 지원서 항목 검증. 허용값, 길이, 형식을 서버가 직접 본다(클라이언트 검증은 믿지 않는다).

import { ProblemError } from "#api/_lib/hono/problem.js";
import { PROOF_PATH_PATTERN } from "#api/_lib/mentor-application/proof.js";
import { MENTOR_APPLY_ERROR } from "#shared/apply/mentor-apply.js";

type FieldKind =
  | "text"
  | "birthDate"
  | "year"
  | "decimal"
  | "enum"
  | "enumArray";

/** 30개 필드 검증 표. kind별로 필요한 옵션 필드가 갈리므로 전부 선택 필드로 둔다. */
interface FieldSpec {
  key: string;
  kind: FieldKind;
  required: boolean;
  max?: number;
  min?: number;
  regex?: RegExp;
  options?: string[];
  errorField?: string;
  emptyReason?: string;
  emptyDetail?: string;
  regexReason?: string;
  regexDetail?: string;
}

// ---------------------------------------------------------------------------
// 허용값 화이트리스트
//
// src/data/mentorApply.js 의 옵션 상수와 **같은 값의 사본**이다. api/ 는 클라이언트
// 번들과 분리된 서버리스 함수라 src/ 를 import 하지 않는 것이 이 저장소의 구조이므로
// 어쩔 수 없이 복제했다. 값의 정본은 DB CHECK 제약(sql, mentor_applications_*_check)
// 이고, 셋 중 하나만 고치면 조용히 어긋나므로 **셋을 항상 함께** 고칠 것.
// ---------------------------------------------------------------------------

// QA 지시(2026-08-21)로 신설, src/data/mentorApply.ts GENDER_OPTIONS 와 값이 같아야 한다.
// mentor_applications.gender 컬럼의 CHECK 제약(supabase/migrations/
// 20260821000006_mentor_apply_gender.sql)과도 반드시 함께 고칠 것, 셋 중 하나만 바뀌면
// 조용히 어긋난다(파일 상단 "허용값 화이트리스트" 주석과 같은 사정).
const GENDERS = ["남", "여"];
const RESIDENCE_REGIONS = [
  // QA 지시(2026-08-21)로 "서울"을 추가했다, src/data/mentorApply.ts MENTOR_REGION_OPTIONS
  // 와 반드시 함께 고칠 것(파일 상단 "허용값 화이트리스트" 주석 참고).
  // QA 시트 행93(2026-09-07)으로 "수도권", "경기". 위 데이터 파일과 항상 동일해야 한다.
  "서울",
  "부산\u00b7경남",
  "경기",
  "대구\u00b7경북",
  "충청\u00b7강원",
  "호남\u00b7제주",
  "해외",
];
const ENROLLMENT_STATUSES = ["재학", "휴학", "졸업"];
const ADMISSION_HISTORIES = ["현역", "재수", "삼수+"];
const FINAL_TRACKS = ["수시", "정시"];
const HIGHSCHOOL_TYPES = [
  "일반고",
  "자율형 사립고",
  "자율형 공립고",
  "외국어고",
  "국제고",
  "과학고",
  "영재학교",
  "예술고\u00b7체육고",
  "특성화\u00b7마이스터",
  "검정고시",
  "대안학교",
  "해외고",
];
const CONSULT_FIELDS = [
  "공부 방법",
  "계획\u00b7시간관리",
  "내신\u00b7시험 대비",
  "진로\u00b7학과",
  "대학\u00b7입시전략",
  "수행평가\u00b7학생부",
];
const CONSULT_GRADES = ["중1~중2", "중3", "고1", "고2", "고3", "N수생"];
const WEEKLY_CAPACITIES = ["1~2회", "3~5회", "6~9회", "10회 이상"];
const AVAILABLE_TIMESLOTS = [
  "평일 오후",
  "평일 저녁",
  "주말 오전",
  "주말 오후",
  "주말 저녁",
];

// 입학년도 범위. src/lib/validators.js 의 isValidAdmissionYear 와 같은 규칙이다
// (하한 1990, 상한 현재연도 + 1). 클라이언트에서 통과한 값이 서버에서 거절되면 안 된다.
const MIN_ADMISSION_YEAR = 1990;

// 이메일 정규식도 src/lib/validators.js 와 동일하게 맞춘다.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------------------
// 필드 스펙
//
// 30개 필드를 if 문으로 나열하면 검사 하나가 빠져도 눈에 띄지 않는다. 표로 두면
// 명세 §폼 명세의 표와 1:1로 대조할 수 있다.
//   kind: 'text' | 'enum' | 'enumArray' | 'year' | 'decimal'
//   max : 문자열 길이 상한. 텍스트영역 4종의 값(600/800/1000/2000)은 명세 확정값이고,
//         한 줄 입력의 상한은 **명세 미정의라 서버 방어용으로 잡은 값**이다.
// 길이는 JS 문자열 length(UTF-16 코드유닛) 기준, validators.js 의 isWithinMaxLength
// 와 같은 기준이라야 클라이언트 통과분이 서버에서 거절되지 않는다.
// ---------------------------------------------------------------------------

const FIELD_SPECS: FieldSpec[] = [
  // 1. 지원자 정보
  { key: "name", kind: "text", required: true, max: 50 },
  { key: "birth_date", kind: "birthDate", required: true },
  // QA 지시(2026-08-21) 신설 필드. supabase/migrations/20260821000006_mentor_apply_gender.sql
  // 참고.
  { key: "gender", kind: "enum", required: true, options: GENDERS },
  { key: "email", kind: "text", required: true, max: 254, regex: EMAIL_REGEX },
  {
    key: "residence_region",
    kind: "enum",
    required: true,
    options: RESIDENCE_REGIONS,
  },
  // 2. 대학 및 합격 전형
  { key: "university", kind: "text", required: true, max: 100 },
  { key: "major", kind: "text", required: true, max: 100 },
  { key: "admission_year", kind: "year", required: true },
  {
    key: "enrollment_status",
    kind: "enum",
    required: true,
    options: ENROLLMENT_STATUSES,
  },
  {
    key: "admission_history",
    kind: "enum",
    required: true,
    options: ADMISSION_HISTORIES,
  },
  {
    key: "final_admission_track",
    kind: "enum",
    required: true,
    options: FINAL_TRACKS,
  },
  { key: "exam_results", kind: "text", required: true, max: 2000 },
  // 3. 출신 고등학교
  { key: "highschool_region", kind: "text", required: true, max: 100 },
  { key: "highschool_name", kind: "text", required: true, max: 100 },
  {
    key: "highschool_type",
    kind: "enum",
    required: true,
    options: HIGHSCHOOL_TYPES,
  },
  { key: "gpa_average", kind: "decimal", required: false, min: 0, max: 9.99 },
  { key: "csat_summary", kind: "text", required: false, max: 200 },
  // 4. 멘토 역량
  {
    key: "consult_fields",
    kind: "enumArray",
    required: true,
    options: CONSULT_FIELDS,
  },
  { key: "strongest_field_reason", kind: "text", required: true, max: 600 },
  {
    key: "consult_grades",
    kind: "enumArray",
    required: true,
    options: CONSULT_GRADES,
  },
  {
    key: "weekly_capacity",
    kind: "enum",
    required: true,
    options: WEEKLY_CAPACITIES,
  },
  {
    key: "available_timeslot",
    kind: "enum",
    required: true,
    options: AVAILABLE_TIMESLOTS,
  },
  { key: "motivation", kind: "text", required: true, max: 1000 },
  { key: "strengths", kind: "text", required: true, max: 1000 },
  { key: "ineffective_method", kind: "text", required: true, max: 600 },
  { key: "situation_answer", kind: "text", required: true, max: 800 },
  { key: "tutoring_experience", kind: "text", required: false, max: 500 },
  // 5. 증빙 서류, 파일 자체가 아니라 api/_routes/mentor-apply-upload-url.js 가 발급한 경로다.
  // 화면 필드 하나(증빙 서류 첨부)에 대응하므로 에러는 이 두 필드 모두 'proof_file'로
  // 흘려보낸다(MentorApplyForm.jsx SERVER_REASON_TO_FIELD 와 맞춘다).
  {
    key: "proof_file_path",
    kind: "text",
    required: true,
    max: 300,
    regex: PROOF_PATH_PATTERN,
    errorField: "proof_file",
    emptyReason: MENTOR_APPLY_ERROR.FILE_REQUIRED,
    emptyDetail: "재학 증빙 서류를 첨부해 주세요.",
    regexReason: MENTOR_APPLY_ERROR.INVALID_FILE_PATH,
    regexDetail:
      "증빙 파일 정보가 올바르지 않습니다. 처음부터 다시 시도해 주세요.",
  },
  // 원본 파일명(표시, 기록용). 사용자가 지어 붙인 값이라 XSS 방지를 위해 화면
  // 렌더링 시 반드시 이스케이프해야 한다(sql/52_mentor_applications.sql 컬럼 주석).
  {
    key: "proof_file_name",
    kind: "text",
    required: false,
    max: 255,
    errorField: "proof_file",
  },
];

// 5. 동의. 앞의 3개는 반드시 true 여야 하고, 뒤의 2개는 값만 받는다.
const REQUIRED_AGREEMENTS = ["agree_terms", "agree_privacy", "agree_identity"];
const OPTIONAL_AGREEMENTS = ["agree_marketing", "agree_ad"];

// ---------------------------------------------------------------------------
// 유틸
// ---------------------------------------------------------------------------

// api/_routes/mentor-apply-upload-url.js 도 같은 트림 규칙으로 phone/fileName/contentType 을
// 다뤄야 두 라우트의 "빈 값" 판정이 어긋나지 않는다.
/** JSON 본문이 객체인지(배열, null 제외). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clean(value: unknown): string {
  return String(value ?? "").trim();
}

/** 생년월일 8자리 + 실제 존재하는 날짜인지. src/lib/validators.js isValidBirthDate 와 동일 규칙. */
export function isValidBirthDate(digits: string): boolean {
  if (!/^\d{8}$/.test(digits)) return false;

  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));

  if (year < 1900) return false;

  // 달력 계산만 하므로 UTC 로 만들고 UTC getter 로 역검증한다(서버 프로세스 TZ 와 무관).
  const birth = new Date(Date.UTC(year, month - 1, day));

  if (
    birth.getUTCFullYear() !== year ||
    birth.getUTCMonth() !== month - 1 ||
    birth.getUTCDate() !== day
  ) {
    return false;
  }

  return birth.getTime() <= Date.now();
}

/**
 * FIELD_SPECS 대로 본문을 검사해 insert 에 쓸 값으로 바꾼다.
 * 어긋난 항목이 있으면 그 항목의 reason, 문구, field 를 실은 400 ProblemError 를 던진다.
 */
export function validateFields(
  body: Record<string, unknown>,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};

  for (const spec of FIELD_SPECS) {
    const raw = body[spec.key];
    const isArrayKind = spec.kind === "enumArray";
    const text = isArrayKind ? "" : clean(raw);
    const empty = isArrayKind
      ? !Array.isArray(raw) || raw.length === 0
      : text === "";

    if (empty) {
      if (spec.required) {
        throw new ProblemError(
          400,
          spec.emptyDetail || "필수 항목이 비어 있습니다.",
          spec.emptyReason || MENTOR_APPLY_ERROR.MISSING_FIELD,
          { field: spec.errorField || spec.key },
        );
      }

      // 선택 항목의 빈 값은 null 로 저장한다. 빈 문자열을 넣으면 "입력했는데 공백"과
      // "입력 안 함"이 구분되지 않는다.
      values[spec.key] = null;
      continue;
    }

    if (spec.kind === "text") {
      if (text.length > (spec.max ?? Number.POSITIVE_INFINITY)) {
        throw new ProblemError(
          400,
          `${spec.max}자 이내로 입력해 주세요.`,
          MENTOR_APPLY_ERROR.TOO_LONG,
          { field: spec.errorField || spec.key },
        );
      }

      if (spec.regex && !spec.regex.test(text)) {
        throw new ProblemError(
          400,
          spec.regexDetail || "형식이 올바르지 않습니다.",
          spec.regexReason || MENTOR_APPLY_ERROR.INVALID_FIELD,
          { field: spec.errorField || spec.key },
        );
      }

      values[spec.key] = text;
      continue;
    }

    if (spec.kind === "birthDate") {
      if (!isValidBirthDate(text)) {
        throw new ProblemError(
          400,
          "생년월일을 숫자 8자리로 정확히 입력해 주세요.",
          MENTOR_APPLY_ERROR.INVALID_FIELD,
          { field: spec.key },
        );
      }

      values[spec.key] = text;
      continue;
    }

    if (spec.kind === "year") {
      const maxYear = new Date().getUTCFullYear() + 1;

      if (
        !/^\d{4}$/.test(text) ||
        Number(text) < MIN_ADMISSION_YEAR ||
        Number(text) > maxYear
      ) {
        throw new ProblemError(
          400,
          `입학년도는 ${MIN_ADMISSION_YEAR}~${maxYear} 사이의 4자리 연도여야 합니다.`,
          MENTOR_APPLY_ERROR.INVALID_FIELD,
          { field: spec.key },
        );
      }

      values[spec.key] = Number(text);
      continue;
    }

    if (spec.kind === "decimal") {
      const parsed = Number(text);

      // numeric(4,2) 컬럼이라 소수 둘째 자리까지만 받는다. 범위를 넘기면 DB 가
      // 22003 을 던지고 그건 프론트가 해석할 수 없는 에러가 된다.
      if (
        !Number.isFinite(parsed) ||
        parsed < (spec.min ?? Number.NEGATIVE_INFINITY) ||
        parsed > (spec.max ?? Number.POSITIVE_INFINITY)
      ) {
        throw new ProblemError(
          400,
          `${spec.min}~${spec.max} 사이의 숫자로 입력해 주세요.`,
          MENTOR_APPLY_ERROR.INVALID_FIELD,
          { field: spec.key },
        );
      }

      values[spec.key] = Math.round(parsed * 100) / 100;
      continue;
    }

    if (spec.kind === "enum") {
      if (!(spec.options ?? []).includes(text)) {
        throw new ProblemError(
          400,
          "선택할 수 없는 값입니다.",
          MENTOR_APPLY_ERROR.INVALID_OPTION,
          { field: spec.key },
        );
      }

      values[spec.key] = text;
      continue;
    }

    if (spec.kind === "enumArray") {
      const picked = [
        ...new Set((Array.isArray(raw) ? raw : []).map((item) => clean(item))),
      ];

      const options = spec.options ?? [];
      const hasUnknown = picked.some((item) => !options.includes(item));

      if (picked.length > options.length || hasUnknown) {
        throw new ProblemError(
          400,
          "선택할 수 없는 값이 포함되어 있습니다.",
          MENTOR_APPLY_ERROR.INVALID_OPTION,
          { field: spec.key },
        );
      }

      values[spec.key] = picked;
    }
  }

  for (const key of REQUIRED_AGREEMENTS) {
    if (body[key] !== true) {
      throw new ProblemError(
        400,
        "필수 약관에 모두 동의해야 제출할 수 있습니다.",
        MENTOR_APPLY_ERROR.AGREEMENT_REQUIRED,
        { field: key },
      );
    }

    values[key] = true;
  }

  for (const key of OPTIONAL_AGREEMENTS) {
    values[key] = body[key] === true;
  }

  return values;
}
