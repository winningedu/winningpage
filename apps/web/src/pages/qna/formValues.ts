// 글쓰기와 수정 입력을 계약(packages/shared/qna/posts.ts createPostBody)으로 검증하고 보낼 본문으로 바꾼다.
// 검증은 서버와 같은 스키마를 써서 화면과 서버 규칙이 갈리지 않게 한다.

import {
  type CreatePostInput,
  createPostBody,
  type QnaPostDetail,
  type UpdatePostInput,
} from "@winning/shared/qna/posts.js";
import type { QNA_MIME_TYPES } from "@winning/shared/qna/uploads.js";
import type { QnaFormValues } from "@/pages/qna/types";

export type FieldErrors = Partial<Record<keyof typeof FIELD_ERROR, string>>;

/** 칸마다 보이는 오류 문구(결정 21). 키는 계약의 경로다. */
export const FIELD_ERROR = {
  kind: "문의 유형을 골라 주세요.",
  title: "제목을 100자 안으로 입력해 주세요.",
  body: "내용을 3000자 안으로 입력해 주세요.",
  "intro.orgName": "기관(학교)명을 입력해 주세요.",
  "intro.orgType": "기관 유형을 골라 주세요.",
  "intro.contactName": "담당자 이름을 입력해 주세요.",
  "intro.expectedUsers": "예상 이용 인원을 1 이상의 숫자로 입력해 주세요.",
} as const;

const EXTENSION_MIME: Record<string, (typeof QNA_MIME_TYPES)[number]> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  pdf: "application/pdf",
};

/** 비밀글은 켜짐으로 시작한다(결정 6). */
export function emptyValues(): QnaFormValues {
  return {
    kind: "",
    title: "",
    body: "",
    isSecret: true,
    intro: { orgName: "", orgType: "", contactName: "", expectedUsers: "" },
    attachments: [],
  };
}

function rawBody(values: QnaFormValues): unknown {
  const { intro } = values;
  return {
    kind: values.kind,
    title: values.title,
    body: values.body,
    isSecret: values.isSecret,
    intro:
      values.kind === "intro"
        ? {
            orgName: intro.orgName,
            orgType: intro.orgType,
            contactName: intro.contactName,
            expectedUsers: Number(intro.expectedUsers),
          }
        : null,
    attachmentIds: values.attachments.map((attachment) => attachment.id),
  };
}

function isField(key: string): key is keyof typeof FIELD_ERROR {
  return key in FIELD_ERROR;
}

export function validate(values: QnaFormValues): FieldErrors {
  const result = createPostBody.safeParse(rawBody(values));
  const errors: FieldErrors = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const key = issue.path.join(".");
    if (isField(key)) errors[key] ??= FIELD_ERROR[key];
  }
  return errors;
}

/** validate 가 빈 결과일 때만 부른다. */
export function toCreateBody(values: QnaFormValues): CreatePostInput {
  return createPostBody.parse(rawBody(values));
}

/** 수정 본문. kind 는 바꿀 수 없어 보내지 않는다. */
export function toUpdateBody(values: QnaFormValues): UpdatePostInput {
  const { kind: _kind, ...rest } = toCreateBody(values);
  return rest;
}

/** 본인 글 응답을 수정 입력으로 바꾼다. 이미 붙은 첨부는 pending 이 아니다(빼도 버리지 않는다, Q1). */
export function valuesOf(post: QnaPostDetail): QnaFormValues {
  const intro = post.own?.intro;
  return {
    kind: post.kind,
    title: post.title,
    body: post.body,
    isSecret: post.isSecret,
    intro: intro
      ? { ...intro, expectedUsers: String(intro.expectedUsers) }
      : emptyValues().intro,
    attachments: (post.attachments ?? []).map((attachment) => ({
      id: attachment.id,
      name: attachment.originalName,
      byteSize: attachment.byteSize,
      pending: false,
    })),
  };
}

/** 작성자 칸 "이름 (소속)". 소속이 없으면 이름만. */
export function authorLabelOf(name: string, org: string | null): string {
  return org ? `${name} (${org})` : name;
}

/** 브라우저가 형식을 비워 주면 확장자로 채운다. 그 밖의 형식은 그대로 두어 업로드 검사가 거절하게 한다. */
export function mimeOf(file: File): string {
  if (file.type) return file.type;
  const dot = file.name.lastIndexOf(".");
  const extension = dot < 0 ? "" : file.name.slice(dot + 1).toLowerCase();
  return EXTENSION_MIME[extension] ?? "";
}
