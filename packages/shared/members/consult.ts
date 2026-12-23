// 회원 상담 기록 API 계약(/api/admin/members/:id/consults, /:id/consult-counselors). 서버(apps/api/_routes/admin/members-detail.ts)가
// 요청을 이 스키마로 검증하고 응답을 이 모양으로 돌려주며, 브라우저(회원 관리 화면 상담 탭)가 응답 스키마로 검증한다.
// 등록과 목록만 있다(수정, 삭제 없음). 상담자는 운영팀(counselorId null) 또는 멘토 회원이다.

import { z } from "zod";

export type ConsultKind = (typeof CONSULT_KINDS)[number];
export type ConsultStatus = (typeof CONSULT_STATUSES)[number];
export type ConsultCreateBody = z.input<typeof consultCreateBody>;
export type ConsultItem = z.output<typeof consultItemSchema>;
export type MemberConsults = z.output<typeof memberConsultsSchema>;
export type ConsultCounselors = z.output<typeof consultCounselorsSchema>;

/** 상담 유형. DB CHECK(member_consult_logs.kind)와 같다. */
export const CONSULT_KINDS = [
  "callmentor",
  "visit",
  "online",
  "parent",
] as const;

/** 상담 상태. DB CHECK(member_consult_logs.status)와 같다. */
export const CONSULT_STATUSES = ["done", "scheduled"] as const;

/** 내용 최대 글자 수. DB CHECK 와 같다. */
export const CONSULT_CONTENT_MAX = 3000;

/** 상담자가 운영팀일 때 저장하고 보이는 이름. */
export const CONSULT_TEAM_NAME = "운영팀";

/** 상담자 행이 지워졌거나 이름이 없을 때 보이는 이름. */
export const CONSULT_GONE_NAME = "탈퇴한 상담자";

/** 멘토 상담자의 표시 문자열. 목록(서버)과 상담자 선택지(화면)가 같이 쓴다. */
export const counselorLabel = (name: string) => `${name} 멘토`;

/** POST /:id/consults. 다섯 키만 받는다(작성자는 서버가 채운다). counselorId 는 필수이고 null 이 운영팀이다. */
export const consultCreateBody = z.strictObject({
  kind: z.enum(CONSULT_KINDS),
  counselorId: z.guid().nullable(),
  status: z.enum(CONSULT_STATUSES),
  consultedAt: z.iso.datetime(),
  content: z
    .string()
    .trim()
    .min(1)
    .max(CONSULT_CONTENT_MAX)
    .refine((value) => !value.includes("\u0000")),
});

/** 상담 기록 한 건. counselorName 은 서버가 완성한 표시 문자열이다. */
export const consultItemSchema = z.object({
  id: z.string(),
  kind: z.enum(CONSULT_KINDS),
  status: z.enum(CONSULT_STATUSES),
  consultedAt: z.iso.datetime(),
  content: z.string(),
  counselorName: z.string(),
});

/** GET /:id/consults 응답. 상담 일시 최신순, 상한 없음. */
export const memberConsultsSchema = z.object({
  items: z.array(consultItemSchema),
});

/** GET /:id/consult-counselors 응답. 이름 있는 활성 멘토. 운영팀은 화면이 더한다. */
export const consultCounselorsSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
});
