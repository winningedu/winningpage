// 본사 프리미엄 지정 API 계약(/api/admin/premium-designations). 서버(apps/api/_routes/admin/premium-designations.ts)가 이 모양으로 돌려준다.

import { z } from "zod";
import { keywordParam } from "#shared/common/keyword.js";
import { pageParam } from "#shared/common/pagination.js";
import { CARRIER_MOBILE_PATTERN } from "#shared/common/phone.js";

export type DesignationList = z.output<typeof designationListSchema>;
export type DesignationDetail = z.output<typeof designationDetailSchema>;
export type DesignationContact = z.output<typeof designationContactSchema>;

export type DesignationStudentList = z.output<
  typeof designationStudentListSchema
>;
export type DesignationParentList = z.output<
  typeof designationParentListSchema
>;
export type DesignationClassList = z.output<typeof designationClassListSchema>;

export type DesignationCreated = z.output<typeof designationCreatedSchema>;

export type DesignationUpdated = z.output<typeof designationUpdatedSchema>;

export type DesignationReleased = z.output<typeof designationReleasedSchema>;

export const designationListQuery = z.object({ page: pageParam });

/** GET /students. 검색어가 비면 빈 목록이다. 앞의 20명만 주고 total 은 전체 수다. */
export const designationStudentQuery = z.object({ q: keywordParam });

/** 지정 화면이 code 로 가르는 값. 학적 함수에서 온 거절(NUMBER_TAKEN 등)은 콘솔과 같은 code 다. */
export const PREMIUM_DESIGNATION_CODE = {
  INVALID_INPUT: "PREMIUM_INVALID_INPUT",
  INACTIVE_ACCOUNT: "PREMIUM_INACTIVE_ACCOUNT",
  PARENT_NOT_LINKED: "PREMIUM_PARENT_NOT_LINKED",
  TENANT_INVALID: "PREMIUM_TENANT_INVALID",
  CLASS_INVALID: "PREMIUM_CLASS_INVALID",
  ALREADY_DESIGNATED: "PREMIUM_ALREADY_DESIGNATED",
  GRADE_NOT_ALLOWED: "PREMIUM_GRADE_NOT_ALLOWED",
  CHANGE_NOT_ALLOWED: "PREMIUM_CHANGE_NOT_ALLOWED",
  GRADUATED_THIS_YEAR: "PREMIUM_GRADUATED_THIS_YEAR",
  VERSION_CONFLICT: "VERSION_CONFLICT",
} as const;

export const designationGradeSchema = z.enum([
  "중1",
  "중2",
  "중3",
  "고1",
  "고2",
  "고3",
  "졸업",
  "N수",
  "해당 없음",
]);

// 지정과 수정이 함께 쓰는 값. 시간대는 기본값이 없고, 아는 이름인지는 DB 함수가 본다.
const termShape = {
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  timeZone: z.string().min(1),
  // 저장하는 값은 그대로 두고, 빈칸과 붙임표를 뺀 모양만 본다.
  phone: z
    .string()
    .trim()
    .refine(
      (phone) => CARRIER_MOBILE_PATTERN.test(phone.replace(/[\s-]/g, "")),
      "휴대폰 번호를 확인해 주십시오.",
    ),
  birthDate: z.iso.date().nullable(),
  contractParentId: z.guid().nullable(),
  under14Consent: z.boolean(),
  parentShareConsent: z.boolean(),
};

const endsAfterStart = (value: { startDate: string; endDate: string }) =>
  value.endDate >= value.startDate;
const END_BEFORE_START = {
  path: ["endDate"],
  message: "종료일은 시작일보다 앞설 수 없습니다.",
};

/** POST / 본문. */
export const designationCreateSchema = z
  .object({
    studentId: z.guid(),
    tenantId: z.guid(),
    classId: z.guid(),
    grade: designationGradeSchema,
    ...termShape,
  })
  .refine(endsAfterStart, END_BEFORE_START);

export const designationCreatedSchema = z.object({ id: z.string() });

/** PUT /:id 본문. 닫힌 지정은 계약 학부모와 선택 동의만 바뀔 수 있고 나머지는 읽은 값을 그대로 보낸다. */
export const designationUpdateSchema = z
  .object({ version: z.int(), ...termShape })
  .refine(endsAfterStart, END_BEFORE_START);

export const designationUpdatedSchema = z.object({ version: z.number() });

/** POST /:id/release. 해제 자체는 늘 끝나고 이전 소속으로 되돌리기만 거절될 수 있다. */
export const designationReleaseSchema = z.object({ version: z.int() });

export const designationReleasedSchema = z.object({
  restoreError: z.string().nullable(),
  restoreReason: z.string().nullable(),
  classNeeded: z.boolean(),
});

/** 경로 :id 가 학생 uuid 인 라우트. */
export const designationStudentParams = z.object({ id: z.guid() });

export const designationItemSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  studentName: z.string().nullable(),
  tenantName: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  timeZone: z.string(),
  releasedAt: z.string().nullable(),
  version: z.number(),
  /** 해제됐는데 소속이 아직 프리미엄 기관이다("소속 정리 필요"). */
  needsCleanup: z.boolean(),
  restoreReason: z.string().nullable(),
  /** 직전 소속으로 돌아갔는데 올해 반이 없다("반 배정 필요"). */
  classNeeded: z.boolean(),
});

/** 경로 :id 가 지정 기록 uuid 인 라우트. */
export const designationIdParams = z.object({ id: z.guid() });

/** GET /:id. 휴대폰은 가린 값이고 원본은 GET /:id/contact 로 받는다. */
export const designationDetailSchema = designationItemSchema.extend({
  phone: z.string().nullable(),
  birthDate: z.string().nullable(),
  under14Consent: z.boolean(),
  parentShareConsent: z.boolean(),
  /** 연결된 계약 학부모. 비활성(탈퇴) 학부모는 null 이다. */
  contractParent: z
    .object({ id: z.string(), name: z.string().nullable() })
    .nullable(),
});

export const designationContactSchema = z.object({
  phone: z.string().nullable(),
});

export const designationListSchema = z.object({
  items: z.array(designationItemSchema),
  total: z.number(),
});

export const designationStudentListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullable(),
      /** 가린 값이다. */
      phone: z.string().nullable(),
      email: z.string().nullable(),
      /** 지금 학년. 지정 화면이 미리 채우고, 비어 있으면 골라야 한다. */
      grade: z.string().nullable(),
    }),
  ),
  total: z.number(),
});

export const designationParentListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullable(),
      phone: z.string().nullable(),
    }),
  ),
  total: z.number(),
});

export const designationClassListSchema = z.object({
  items: z.array(
    z.object({
      tenantId: z.string(),
      tenantName: z.string(),
      classId: z.string(),
      className: z.string(),
      groupName: z.string().nullable(),
      /** null 이면 학년을 가리지 않는 반이다. */
      grade: z.string().nullable(),
    }),
  ),
  total: z.number(),
});
