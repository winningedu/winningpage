// 학생 본인 공용 프로필 계약. /api/student-profile 아래 세 경로(성장설계, 심화탐구, 자기평가가 함께 쓴다)의 요청, 응답 스키마와 problem code.
// 대상은 언제나 토큰의 사용자 한 명이다. 요청에 profile_id 를 받지 않는다.
// 칸 값의 범위는 student_profiles 의 CHECK 제약과 같다(DB 가 받지 않는 값은 400 이 된다).

import { z } from "zod";

export const STUDENT_PROFILE_CODE = {
  NOT_FOUND: "STUDENT_PROFILE_NOT_FOUND",
} as const;

const GRADES = [
  "중1",
  "중2",
  "중3",
  "고1",
  "고2",
  "고3",
  "졸업",
  "N수",
] as const;
const SCHOOL_TYPES = ["일반고", "특목고", "특목,자사,영재고"] as const;
const UNIVERSITIES_MAX = 2;
/** 진로, 학과, 희망 대학 한 칸의 최대 글자 수. DB 는 text 라 제한이 없어 계약이 막는다. 심화탐구 진로 칸의 80자와 같다. */
export const STUDENT_PROFILE_TEXT_MAX = 80;

/** GET /api/student-profile/name: profiles 본인 행의 이름. 없거나 비면 null. */
export const studentNameResponse = z.object({ name: z.string().nullable() });

/**
 * PUT /api/student-profile: 본인 행 upsert. 보낸 칸만 쓴다.
 * 화면마다 쓰는 칸이 다르다(심화탐구 학년, 학기, 진로 / 자기평가 기본 입력 + 학과, 희망 대학 / 성장설계 시작 + 학교 유형, 입학 연도).
 */
export const studentProfileBody = z.strictObject({
  grade: z.enum(GRADES),
  semester: z.union([z.literal(1), z.literal(2)]),
  career: z.string().max(STUDENT_PROFILE_TEXT_MAX).nullable().optional(),
  department: z.string().max(STUDENT_PROFILE_TEXT_MAX).nullable().optional(),
  universities: z
    .array(z.string().max(STUDENT_PROFILE_TEXT_MAX))
    .max(UNIVERSITIES_MAX)
    .optional(),
  school_type: z.enum(SCHOOL_TYPES).optional(),
  admission_year: z.int().min(2000).max(2100).optional(),
});

/** POST /api/student-profile/promote: 새 학년도 승급. 학년과 학기만 바꾼다. */
export const studentPromoteBody = z.strictObject({
  grade: z.union([z.literal(2), z.literal(3)]),
  semester: z.literal(1),
});
