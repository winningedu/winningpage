// 온라인문의 관리자 API 계약. /api/admin/qna 아래(권한 qnaPosts). 조회도 감사 행이 남는다.
// 동작은 하위 경로마다 따로이고(answer, status, memo, assignee, hide, unhide, redact), 화면이 받은 updatedAt 과 같을 때만 쓴다.
// updatedAt 은 서버가 DB 문자열을 그대로 돌려준 값이다. 0행이면 409 QNA_ADMIN_ERROR.STALE.

import { z } from "zod";
import {
  bodyText,
  introFields,
  QNA_INTRO_STATUSES,
  QNA_PAGE_MAX,
  qnaKind,
  qnaStatus,
  titleText,
} from "#shared/qna/posts.js";
import { QNA_MIME_TYPES } from "#shared/qna/uploads.js";

export type QnaAdminErrorCode =
  (typeof QNA_ADMIN_ERROR)[keyof typeof QNA_ADMIN_ERROR];

export type QnaAnswerNotice = (typeof QNA_ANSWER_NOTICES)[number];

export type AdminListQuery = z.output<typeof adminListQuery>;

export type AdminExportQuery = z.output<typeof adminExportQuery>;

export type AdminQnaList = z.output<typeof adminListSchema>;

export type AdminQnaExport = z.output<typeof adminExportSchema>;

export type AdminQnaDetail = z.output<typeof adminDetailSchema>;

export type AdminQnaSaved = z.output<typeof adminSavedSchema>;

export type AdminQnaAnswerSaved = z.output<typeof adminAnswerSavedSchema>;

export type AdminQnaAssignees = z.output<typeof adminAssigneesSchema>;

export type AdminQnaAlertRecipients = z.output<
  typeof adminAlertRecipientsSchema
>;

/**
 * STALE 409: updatedAt 이 다르거나 조건이 맞지 않아 0행(이미 답변, 이미 숨김 등).
 * INTRO_ONLY 400: 상태 변경과 담당자 지정은 도입 문의만.
 * ASSIGNEE_INVALID 400: 담당자가 본사 관리자가 아니다.
 * ALERT_RECIPIENT_INVALID 400: 새 문의 알림 받는 직원이 본사 관리자가 아니다.
 * STALE 은 알림 받는 직원 저장에도 쓴다(updatedAt 이 다르거나 처음 저장이 겹쳤을 때).
 * DB check 위반(23514)은 공통 VALIDATION_FAILED 400 이다.
 */
export const QNA_ADMIN_ERROR = {
  STALE: "qna_post_stale",
  INTRO_ONLY: "qna_intro_only",
  ASSIGNEE_INVALID: "qna_assignee_invalid",
  ALERT_RECIPIENT_INVALID: "qna_alert_recipient_invalid",
} as const;

/** 첫 답변 알림톡 결과. 관리자 토스트가 그대로 알린다. */
export const QNA_ANSWER_NOTICES = [
  "sent",
  "failed",
  "no_phone",
  "no_profile",
  "no_time_zone",
] as const;

export const QNA_MEMO_MAX = 2000;

/** GET /api/admin/qna/posts. 최신순, 숨긴 글과 삭제 글도 나온다. */
export const adminListQuery = z.object({
  kind: qnaKind.optional(),
  status: qnaStatus.optional(),
  page: z.coerce.number().int().min(1).max(QNA_PAGE_MAX).default(1),
});

/** 엑셀용 전체 목록(목록과 같은 필터, 쪽 없음). */
export const adminExportQuery = adminListQuery.omit({ page: true });

/** GET :id/attachments/:attId. 그 글에 붙었던 첨부만(뺀 첨부 포함). */
export const adminAttachmentParams = z.object({
  id: z.guid(),
  attId: z.guid(),
});

/** 숨김, 숨김 해제. */
export const adminVersionBody = z.object({ updatedAt: z.string().min(1) });

/** POST :id/answer. 첫 답변만(답변 수정 없음). 이용과 기타는 상태가 answered 로 바뀐다. */
export const adminAnswerBody = adminVersionBody.extend({ body: bodyText });

/** PATCH :id/status. 도입 문의만. */
export const adminStatusBody = adminVersionBody.extend({
  status: z.enum(QNA_INTRO_STATUSES),
});

export const adminMemoBody = adminVersionBody.extend({
  memo: z.string().max(QNA_MEMO_MAX).nullable(),
});

/** PATCH :id/assignee. 도입 문의만, 본사 관리자만. */
export const adminAssigneeBody = adminVersionBody.extend({
  assigneeId: z.guid().nullable(),
});

/** POST :id/redact. 가린 제목과 본문. 처음 원문은 original_title, original_body 에 한 번만 남는다. */
export const adminRedactBody = adminVersionBody.extend({
  title: titleText,
  body: bodyText,
});

const flags = {
  isSecret: z.boolean(),
  hidden: z.boolean(),
  deleted: z.boolean(),
  redacted: z.boolean(),
};

/** 목록 행. 본문, 답변, 원문은 GET :id 에서만 준다. */
const adminListItem = z.object({
  id: z.string(),
  number: z.number(),
  kind: qnaKind,
  title: z.string(),
  authorName: z.string(),
  status: qnaStatus,
  ...flags,
  answered: z.boolean(),
  intro: introFields.nullable(),
  assigneeName: z.string().nullable(),
  createdAt: z.string(),
});

export const adminListSchema = z.object({
  items: z.array(adminListItem),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

/** 엑셀 행. 가리기 전 원문과 관리자 메모는 넣지 않는다. */
const adminExportRow = z.object({
  number: z.number(),
  kind: qnaKind,
  status: qnaStatus,
  title: z.string(),
  body: z.string(),
  authorName: z.string(),
  authorOrg: z.string().nullable(),
  ...flags,
  intro: introFields.nullable(),
  answerBody: z.string().nullable(),
  answeredAt: z.string().nullable(),
  assigneeName: z.string().nullable(),
  createdAt: z.string(),
});

export const adminExportSchema = z.object({ items: z.array(adminExportRow) });

const adminAttachment = z.object({
  id: z.string(),
  originalName: z.string(),
  mime: z.enum(QNA_MIME_TYPES),
  byteSize: z.number(),
  /** 수정 때 작성자가 뺀 첨부. */
  detached: z.boolean(),
  createdAt: z.string(),
});

/** GET :id. 전체 이름, 비밀글 원문, 가리기 전 원문, 첨부 목록(서명 URL 없음). */
export const adminDetailSchema = z.object({
  id: z.string(),
  number: z.number(),
  kind: qnaKind,
  status: qnaStatus,
  title: z.string(),
  body: z.string(),
  isSecret: z.boolean(),
  authorName: z.string(),
  authorOrg: z.string().nullable(),
  intro: introFields.nullable(),
  answer: z
    .object({
      body: z.string(),
      answeredAt: z.string(),
      answeredByName: z.string().nullable(),
    })
    .nullable(),
  adminMemo: z.string().nullable(),
  assigneeId: z.string().nullable(),
  hiddenAt: z.string().nullable(),
  redactedAt: z.string().nullable(),
  original: z.object({ title: z.string(), body: z.string() }).nullable(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  attachments: z.array(adminAttachment),
});

/** 동작 성공 응답. 화면은 다음 동작에 이 updatedAt 을 보낸다. */
export const adminSavedSchema = z.object({ updatedAt: z.string() });

export const adminAnswerSavedSchema = adminSavedSchema.extend({
  notice: z.enum(QNA_ANSWER_NOTICES),
});

/** GET /api/admin/qna/assignees. 본사 관리자 id 와 이름만. */
export const adminAssigneesSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
});

/** 새 문의 알림을 받을 직원 수 상한. */
export const QNA_ALERT_RECIPIENTS_MAX = 10;

/**
 * PUT /api/admin/qna/alert-recipients. 받는 직원 id 전체를 통째로 바꾼다(빈 목록은 알림 끔).
 * updatedAt 은 GET 이 준 값이고, 아직 저장한 적이 없으면 null 이다.
 */
export const adminAlertRecipientsBody = z.object({
  updatedAt: z.string().min(1).nullable(),
  ids: z
    .array(z.guid())
    .max(QNA_ALERT_RECIPIENTS_MAX)
    .refine(
      (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
    ),
});

/** GET, PUT /api/admin/qna/alert-recipients 응답. 지금도 본사 관리자인 직원의 id 와 이름만 준다(번호는 주지 않는다). */
export const adminAlertRecipientsSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
  updatedAt: z.string().nullable(),
});
