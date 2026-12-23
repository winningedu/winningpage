// 온라인문의 게시판 공개, 회원 API 계약. GET, POST /api/qna/posts, GET, PATCH, DELETE /api/qna/posts/:id.
// 서버(apps/api/_routes/qna/)는 요청 스키마로 검증하고, 브라우저(apps/web/src/pages/qna/api.ts)는 응답 스키마로 검증한다.
// 보기 규칙: 삭제 글은 모두에게 404. 비밀글(is_secret)은 목록과 검색에 실제 제목과 locked true 로 보이고(결정 33),
// 본인 글이 아니면 상세와 첨부는 404. 미게시 글(hidden_at)은 본인 글만 목록, 상세에 나오고 unpublished true 다(결정 34). 응답에 answered_by, admin_memo, assignee_id, author_id, 가리기 전 원문은 없다.

import { z } from "zod";
import { QNA_MIME_TYPES, QNA_POST_FILE_COUNT } from "#shared/qna/uploads.js";

export type QnaKind = z.output<typeof qnaKind>;

export type QnaStatus = z.output<typeof qnaStatus>;

export type QnaErrorCode = (typeof QNA_ERROR)[keyof typeof QNA_ERROR];

/** 브라우저가 보내는 모양. */
export type CreatePostInput = z.input<typeof createPostBody>;

/** 브라우저가 보내는 모양. */
export type UpdatePostInput = z.input<typeof updatePostBody>;

export type QnaListQuery = z.output<typeof listQuery>;

export type QnaIntro = z.output<typeof introFields>;

export type QnaPostList = z.output<typeof postListSchema>;

export type QnaPostDetail = z.output<typeof postDetailSchema>;

export type QnaPostSaved = z.output<typeof postSavedSchema>;

export const QNA_KINDS = ["intro", "usage", "etc"] as const;

export const QNA_ORG_TYPES = [
  "school",
  "institution",
  "company",
  "group",
] as const;

/** 도입 문의 상태. 관리자가 고른다. */
export const QNA_INTRO_STATUSES = [
  "received",
  "consulting",
  "done",
  "hold",
] as const;

/** 이용 문의와 기타 상태. 답변을 따른다(답변 전 waiting, 답변 뒤 answered). */
export const QNA_ANSWER_STATUSES = ["waiting", "answered"] as const;

export const QNA_TITLE_MAX = 100;

export const QNA_BODY_MAX = 3000;

export const QNA_PAGE_SIZE = 10;

/** 쪽 번호 상한. 터무니없이 큰 값이 DB 범위 오류가 되지 않게 계약에서 자른다. */
export const QNA_PAGE_MAX = 10000;

/** 회원별 최근 1시간 글 수. 이미 이만큼이면 다음 글은 WC111(삭제 글 포함). */
export const QNA_HOURLY_POST_LIMIT = 5;

/**
 * 게시판 problem code. 없는 글, 삭제 글, 남의 잠긴 글은 공통 NOT_FOUND(404), 로그인 없는 "내 문의" 는 UNAUTHENTICATED(401).
 * BOARD_CLOSED 403: app_settings.qna_board_enabled 가 true 가 아니다(행이 없거나 boolean 이 아니면 닫힘).
 * PROFILE_NAME_MISSING 400: 프로필 이름이 비어 있다.
 * POST_RATE_LIMITED 429, ATTACHMENT_INVALID 400, ATTACHMENT_LIMIT 400: 정의자 함수 SQLSTATE(QNA_DB_ERROR).
 * POST_LOCKED 409: 답변 뒤이거나 상태가 waiting, received 가 아니라 수정, 삭제할 수 없다.
 * POST_REDACTED 409: 관리자가 개인정보를 가린 글의 수정(삭제는 된다).
 */
export const QNA_ERROR = {
  BOARD_CLOSED: "qna_board_closed",
  PROFILE_NAME_MISSING: "qna_profile_name_missing",
  POST_RATE_LIMITED: "qna_post_rate_limited",
  ATTACHMENT_INVALID: "qna_attachment_invalid",
  ATTACHMENT_LIMIT: "qna_attachment_limit",
  POST_LOCKED: "qna_post_locked",
  POST_REDACTED: "qna_post_redacted",
} as const;

/**
 * fn_qna_create_post, fn_qna_update_post 가 던지는 SQLSTATE 의 응답.
 * WC114(고칠 수 없는 글)는 라우트가 글을 한 번 읽어 404, POST_LOCKED, POST_REDACTED 를 가린다.
 */
export const QNA_DB_ERROR = {
  WC111: { status: 429, code: QNA_ERROR.POST_RATE_LIMITED },
  WC112: { status: 400, code: QNA_ERROR.ATTACHMENT_INVALID },
  WC113: { status: 400, code: QNA_ERROR.ATTACHMENT_LIMIT },
} as const;

export const qnaKind = z.enum(QNA_KINDS);

export const qnaStatus = z.enum([
  ...QNA_INTRO_STATUSES,
  ...QNA_ANSWER_STATUSES,
]);

/** 줄바꿈, 탭 같은 제어 문자는 알림톡 변수에 가짜 줄을 넣을 수 있어 한 줄 칸에서는 받지 않는다. */
const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]+$/u, "줄바꿈 같은 제어 문자는 쓸 수 없어요");

export const titleText = singleLine(QNA_TITLE_MAX);

/** 본문은 받은 그대로 저장한다(일반 텍스트). 공백만 있으면 거절한다. */
export const bodyText = z
  .string()
  .max(QNA_BODY_MAX)
  .refine((value) => value.trim() !== "");

/** 도입 문의 추가 칸. kind 가 intro 일 때만 있고, 아니면 intro 는 null 이다(DB check 와 같다). */
export const introFields = z.strictObject({
  orgName: singleLine(100),
  orgType: z.enum(QNA_ORG_TYPES),
  contactName: singleLine(50),
  expectedUsers: z.int().min(1).max(2147483647),
});

const attachmentIds = z
  .array(z.guid())
  .max(QNA_POST_FILE_COUNT)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "같은 첨부가 두 번 있어요",
  });

/** 경로 :id 가 글 uuid 인 라우트. */
export const postIdParams = z.object({ id: z.guid() });

/** GET /api/qna/posts. q 는 공개 목록에 나오는 글의 제목에 건다. mine 은 로그인 필요. */
export const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(QNA_PAGE_MAX).default(1),
  kind: qnaKind.optional(),
  q: z.string().trim().max(QNA_TITLE_MAX).optional(),
  mine: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

/** POST /api/qna/posts. 이름과 소속은 서버가 프로필에서 채운다(결정 11). attachmentIds 는 붙일 대기 첨부. */
export const createPostBody = z
  .strictObject({
    kind: qnaKind,
    title: titleText,
    body: bodyText,
    isSecret: z.boolean(),
    intro: introFields.nullable(),
    attachmentIds,
  })
  .refine((post) => (post.kind === "intro") === (post.intro !== null), {
    path: ["intro"],
    message: "도입 문의만 기관 정보를 받아요",
  });

/** PATCH /api/qna/posts/:id. kind 는 바꿀 수 없다. attachmentIds 는 수정 뒤 남을 첨부 전체 목록이다. */
export const updatePostBody = z.strictObject({
  title: titleText,
  body: bodyText,
  isSecret: z.boolean(),
  intro: introFields.nullable(),
  attachmentIds,
});

const postListItem = z.object({
  id: z.string(),
  number: z.number(),
  kind: qnaKind,
  title: z.string(),
  /** 자물쇠 표시. is_secret. */
  locked: z.boolean(),
  /** 미게시 글(hidden_at). 본인 글일 때만 목록에 나오고 "[미게시]" 로 표시한다. */
  unpublished: z.boolean(),
  /** 본인 글이면 원래 이름, 아니면 maskName 값. */
  authorName: z.string(),
  status: qnaStatus,
  createdAt: z.string(),
  isMine: z.boolean(),
});

export const postListSchema = z.object({
  items: z.array(postListItem),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

const attachmentSchema = z.object({
  id: z.string(),
  originalName: z.string(),
  mime: z.enum(QNA_MIME_TYPES),
  byteSize: z.number(),
});

/** GET /api/qna/posts/:id. 비회원 응답에는 attachments 가 없다(결정 7). own 은 본인 글일 때만 있다. */
export const postDetailSchema = z.object({
  id: z.string(),
  number: z.number(),
  kind: qnaKind,
  title: z.string(),
  body: z.string(),
  isSecret: z.boolean(),
  authorName: z.string(),
  status: qnaStatus,
  createdAt: z.string(),
  isMine: z.boolean(),
  answer: z.object({ body: z.string(), answeredAt: z.string() }).nullable(),
  attachments: z.array(attachmentSchema).optional(),
  own: z
    .object({
      authorOrg: z.string().nullable(),
      intro: introFields.nullable(),
      /** 관리자가 개인정보를 가린 글. 원문은 내보내지 않는다. */
      redacted: z.boolean(),
    })
    .nullable(),
});

/** POST, PATCH 성공 응답. DELETE 는 204 다. */
export const postSavedSchema = z.object({ id: z.string() });

/** GET /api/qna/posts/author. 글을 저장할 때 서버가 채우는 이름과 소속을 미리 보여 준다. */
export const authorPreviewSchema = z.object({
  name: z.string(),
  org: z.string().nullable(),
});
