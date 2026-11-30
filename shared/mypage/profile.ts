// 마이페이지 본인 프로필 계약. GET, PATCH /api/mypage/profile 의 요청과 응답 스키마.
// 읽기는 본인 행의 화면용 칸만 돌려준다. 저장은 학교, 시간대, 수신 동의 다섯 칸만 받는다(이름, 연락처, 역할, 소속은 다른 경로가 맡는다).

import { z } from "zod";

export const myProfileResponse = z.looseObject({
  id: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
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
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "저장할 값이 없습니다.",
  });

export type UpdateProfileBody = z.input<typeof updateProfileBody>;

/** 저장한 칸을 그대로 돌려준다. */
export const updateProfileResponse = z.looseObject({
  school_type: z.string().optional(),
  school_name: z.string().optional(),
  time_zone: z.string().optional(),
  marketing_agreed: z.boolean().optional(),
  ads_agreed: z.boolean().optional(),
});
