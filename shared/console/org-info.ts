// GET, PATCH /api/console/org-info 계약(W17 내정보관리). 기관 정보를 읽고, 최종확인 전까지 학교 관리자가 입력 항목을 고친다.
// 소속코드는 읽기 전용이라 PATCH 에서 받지 않는다(알 수 없는 항목은 400). 쓰는 항목은 앞뒤 공백을 떼고, 비어 있어도 되는 항목은 빈 문자열을 null 로 저장한다.

import { z } from "zod";
import { EMAIL_PATTERN } from "#shared/common/email.js";

/** 브라우저가 보내는 모양. */
export type OrgInfoPatchRequest = z.input<typeof orgInfoPatchRequestSchema>;

const MAX_LENGTH = 200;
const PHONE = /^[0-9-]+$/;
const HOMEPAGE = /^https?:\/\/\S+$/;

const requiredText = z.string().trim().min(1).max(MAX_LENGTH);

// 비어 있으면 null, 아니면 형식(pattern)을 지켜야 한다.
const optionalText = (pattern?: RegExp) =>
  z
    .string()
    .trim()
    .max(MAX_LENGTH)
    .refine((value) => value === "" || !pattern || pattern.test(value))
    .transform((value) => (value === "" ? null : value));

export const orgInfoPatchRequestSchema = z
  .strictObject({
    /** 화면이 그린 기관 id. 쓸 기관은 항상 세션의 행위자이고, 다르면 409 SESSION_CHANGED 다. */
    tenantId: z.string().min(1),
    name: requiredText.optional(),
    address: optionalText().optional(),
    mainPhone: optionalText(PHONE).optional(),
    contactPhone: optionalText(PHONE).optional(),
    contactMobile: optionalText(PHONE).optional(),
    homepage: optionalText(HOMEPAGE).optional(),
    contactEmail: optionalText(EMAIL_PATTERN).optional(),
  })
  .refine((body) => Object.keys(body).length > 1);

export const orgInfoResponseSchema = z.object({
  tenantId: z.string(),
  updatedAt: z.string(),
  code: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  mainPhone: z.string().nullable(),
  contactPhone: z.string().nullable(),
  contactMobile: z.string().nullable(),
  homepage: z.string().nullable(),
  contactEmail: z.string().nullable(),
  infoConfirmedAt: z.string().nullable(),
});

export const orgInfoPatchResponseSchema = z.object({ updatedAt: z.string() });
