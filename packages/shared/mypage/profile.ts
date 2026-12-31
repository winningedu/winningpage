// 마이페이지 본인 프로필 계약. GET, PATCH /api/mypage/profile 의 요청과 응답 스키마.
// 읽기는 본인 행의 화면용 칸만 돌려준다. 저장은 학교, 시간대, 수신 동의, 생년월일 여섯 칸만 받는다(이름, 연락처, 역할, 소속은 다른 경로가 맡는다). 생년월일은 학생이 비어 있을 때 한 번만 넣을 수 있다.

import { z } from "zod";
import { isoDate } from "#shared/common/iso-date.js";

export type UpdateProfileBody = z.input<typeof updateProfileBody>;

export const myProfileResponse = z.looseObject({
  id: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  // 발급 계정의 로그인 아이디. 내 정보가 합성 이메일 대신 보인다.
  username: z.string().nullish(),
  phone: z.string().nullable(),
  guardian_phone: z.string().nullable(),
  region: z.string().nullable(),
  school_type: z.string().nullable(),
  school_name: z.string().nullable(),
  member_type: z.string().nullable(),
  role: z.string(),
  birth_date: z.string().nullable(),
  gender: z.string().nullable(),
  time_zone: z.string(),
  marketing_agreed: z.boolean().nullable(),
  ads_agreed: z.boolean().nullable(),
});

/** 받은 칸만 저장한다. 다른 칸(id, role 등)이 오면 400 이다. */
export const updateProfileBody = z
  .strictObject({
    school_type: z.string().optional(),
    school_name: z.string().optional(),
    time_zone: z.string().min(1).optional(),
    marketing_agreed: z.boolean().optional(),
    ads_agreed: z.boolean().optional(),
    // 학생이 처음 한 번만 넣을 수 있다. 오늘 이전인지와 학생인지, 이미 값이 있는지는 라우트가 본다.
    birth_date: isoDate.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "저장할 값이 없습니다.",
  });

/** 저장한 칸을 그대로 돌려준다. */
export const updateProfileResponse = z.looseObject({
  school_type: z.string().optional(),
  school_name: z.string().optional(),
  time_zone: z.string().optional(),
  marketing_agreed: z.boolean().optional(),
  ads_agreed: z.boolean().optional(),
  birth_date: z.string().optional(),
});

/** PATCH 의 birth_date 거절 사유. 400 VALIDATION_FAILED 는 PROBLEM_CODE 를 쓴다. */
export const PROFILE_CODE = {
  /** 학생이 아닌 프로필(학부모 등)은 생년월일을 직접 넣을 수 없다. 403. */
  NOT_STUDENT: "NOT_STUDENT",
  /** 이미 생년월일이 있어 바꿀 수 없다. 409. */
  BIRTH_DATE_LOCKED: "BIRTH_DATE_LOCKED",
  /** 법정대리인 본인확인으로 가입한 학생이 그 확인 날짜에 만 14세 이상이 되는 날짜를 넣었다. 400. */
  BIRTH_DATE_NOT_UNDER14: "BIRTH_DATE_NOT_UNDER14",
} as const;
