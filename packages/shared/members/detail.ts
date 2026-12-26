// 회원 상세 API 계약(/api/admin/members/:id 와 그 아래 경로). 서버(apps/api/_routes/admin/members-detail.ts)가 이 모양으로 돌려주고,
// 브라우저(회원 관리 화면)가 응답 스키마로 검증한다. 목록과 행 모양은 contract.ts 에 있다.

import { z } from "zod";

export type MemberPatchBody = z.input<typeof memberPatchBody>;
export type MemberTenantBody = z.input<typeof memberTenantBody>;
export type MemberLinks = z.output<typeof memberLinksSchema>;
export type MemberContact = z.output<typeof memberContactSchema>;
export type MemberServices = z.output<typeof memberServicesSchema>;
export type MemberOrders = z.output<typeof memberOrdersSchema>;
export type MemberRefunds = z.output<typeof memberRefundsSchema>;
export type MemberMessages = z.output<typeof memberMessagesSchema>;

/** 회원 상세 경로가 쓰는 도메인 오류 코드. 문구는 서버가 정한다. */
export const MEMBER_ERROR = {
  STUDENT_TENANT_REQUIRED: "STUDENT_TENANT_REQUIRED",
  PHONE_TAKEN: "PHONE_TAKEN",
  OTHER_TENANT_ENROLLMENT: "OTHER_TENANT_ENROLLMENT",
  TENANT_NOT_FOUND: "TENANT_NOT_FOUND",
  MEMBER_INACTIVE: "MEMBER_INACTIVE",
  COUNSELOR_INVALID: "COUNSELOR_INVALID",
  RESEND_NOT_ALLOWED: "RESEND_NOT_ALLOWED",
} as const;

/** 경로 :id 가 회원 uuid 인 라우트. 값이 .or() 필터 문자열에 들어가므로 uuid 만 통과시킨다. */
export const memberIdParams = z.object({ id: z.guid() });

/** POST /:id/messages/:logId/resend 의 경로. logId 는 발송 이력 id 다. */
export const memberMessageParams = memberIdParams.extend({
  logId: z.coerce.number().int().positive(),
});

const text = z.string().nullable().optional();

/** PATCH /:id. 화면이 쓰는 두 열만 받고 다른 키는 막는다(role 등 권한 열 보호). 둘 중 하나는 있어야 한다. */
export const memberPatchBody = z
  .strictObject({ member_category: text, guardian_phone: text })
  .refine(
    (body) =>
      body.member_category !== undefined || body.guardian_phone !== undefined,
  );

/** PUT /:id/tenant. null 은 소속 해제다. */
export const memberTenantBody = z.strictObject({
  tenantId: z.guid().nullable(),
});

const nullishText = z.string().nullish();

/** GET /:id/links 응답. 상대 프로필을 못 찾으면 profile 은 null. */
export const memberLinksSchema = z.object({
  items: z.array(
    z.object({
      linkId: z.string(),
      status: z.string(),
      profile: z
        .object({
          id: z.string(),
          name: nullishText,
          email: nullishText,
          phone: nullishText,
        })
        .nullable(),
    }),
  ),
});

/** GET /:id/contact 응답. 가리지 않은 연락처(REV-01#16.3). links 는 연결된 상대의 연락처다. */
export const memberContactSchema = z.object({
  phone: z.string().nullable(),
  email: z.string().nullable(),
  landline: z.string().nullable(),
  guardian_phone: z.string().nullable(),
  links: z.array(
    z.object({ linkId: z.string(), phone: nullishText, email: nullishText }),
  ),
});

/** GET /:id/services 응답. */
export const memberServicesSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      program_key: z.string(),
      payment_status: nullishText,
      access_status: nullishText,
      paid_amount: z.number().nullish(),
      starts_at: nullishText,
      expires_at: nullishText,
      access_started_at: nullishText,
      access_expires_at: nullishText,
    }),
  ),
});

/** GET /:id/orders 응답. */
export const memberOrdersSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      student_profile_id: nullishText,
      parent_profile_id: nullishText,
      status: nullishText,
      order_name: nullishText,
      amount: z.number().nullish(),
      list_amount: z.number().nullish(),
      discount_amount: z.number().nullish(),
      method: nullishText,
      paid_at: nullishText,
      created_at: nullishText,
    }),
  ),
});

/** GET /:id/refunds 응답(REV-02#9). 회원이 신청자 또는 이용 학생인 환불 신청. 환불 신청 목록과 같은 칸이되 환불 계좌는 싣지 않는다. */
export const memberRefundsSchema = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      order_id: z.string(),
      amount: z.number(),
      reason: nullishText,
      status: z.string(),
      created_at: z.string(),
      completed_at: nullishText,
    }),
  ),
});

/** GET /:id/messages 응답. 최근 100건. */
export const MEMBER_MESSAGES_LIMIT = 100;

export const memberMessagesSchema = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      template_key: z.string(),
      channel: z.string(),
      subject: nullishText,
      message: z.string(),
      status: z.string(),
      provider_message: nullishText,
      sent_at: z.string(),
      /** 벤더 응답 시간 초과로 실패한 건. 갔을 수 있어 화면이 확인을 받는다. */
      maybe_delivered: z.boolean().optional(),
      /** 재발송 버튼을 둘 이력인지. 서버의 재발송 판정과 같은 기준이다. */
      can_resend: z.boolean(),
    }),
  ),
});
