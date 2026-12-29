// 온라인문의 첨부 계약. POST /api/qna/upload-url, DELETE /api/qna/uploads/:id, GET /api/qna/attachments/:id 의 스키마와 한도.
// 한도 숫자는 마이그레이션 fn_qna_create_post, fn_qna_update_post 와 버킷(supabase/config.toml, supabase/data 버킷 SQL)이 같은 값을 쓴다
// (supabase/grants/qna.test.ts 가 대조한다).

import { z } from "zod";
import { hasStudentRecordName } from "#shared/common/studentRecord.js";

export type QnaMime = (typeof QNA_MIME_TYPES)[number];

export type QnaUploadErrorCode =
  (typeof QNA_UPLOAD_ERROR)[keyof typeof QNA_UPLOAD_ERROR];

type UploadFileError = Extract<
  QnaUploadErrorCode,
  "qna_file_type" | "qna_file_too_large" | "qna_record_book"
>;

export type UploadUrlBody = z.output<typeof uploadUrlBody>;

export type AttachmentUrl = z.output<typeof attachmentUrlSchema>;

export const QNA_BUCKET = "qna-attachments";

export const QNA_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "application/pdf",
] as const;

/** 형식마다 받는 확장자(소문자). 파일 이름 확장자가 신고 형식과 짝이 맞아야 한다(결정 20). */
const EXTENSIONS: Record<QnaMime, readonly string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "application/pdf": ["pdf"],
};

/** 파일당 30MB(30MiB). 버킷 file_size_limit 과 같다. */
export const QNA_FILE_MAX_BYTES = 31457280;

/** 글당 첨부 5개, 합계 30MB(결정 13). 등록과 수정 정의자 함수가 연결 뒤 센다(WC113). */
export const QNA_POST_FILE_COUNT = 5;

export const QNA_POST_TOTAL_BYTES = 31457280;

/** 회원별 최근 1시간 업로드 URL 발급 수. fn_take_ip_attempt 를 범위 QNA_UPLOAD_RATE_SCOPE, 키 회원 id 로 쓴다. */
export const QNA_UPLOAD_HOURLY_LIMIT = 30;

export const QNA_UPLOAD_RATE_SCOPE = "qna_upload_url";

/** 저장하는 원래 파일 이름의 최대 길이. */
export const QNA_FILE_NAME_MAX = 200;

/** 업로드 cacheControl 과 내려받기 서명 URL 의 초. 숨김, 비밀 전환, 빼기, 삭제 뒤 CDN 캐시가 오래 열리지 않게 짧게 둔다. */
export const QNA_SIGNED_URL_SECONDS = 60;

/**
 * 첨부 problem code. 모두 400 이고 아래 둘만 다르다.
 * UPLOAD_RATE_LIMITED 429, FILE_CHECK_UNAVAILABLE 503(첫 바이트 읽기 실패, 파일을 지우지 않는다).
 * FILE_CONTENT: Storage 의 크기, 형식이나 첫 바이트가 행과 다르다(행을 차지하고 파일을 지운다).
 * FILE_MISSING: Storage info() 오류(지우지 않는다).
 */
export const QNA_UPLOAD_ERROR = {
  FILE_TYPE: "qna_file_type",
  FILE_TOO_LARGE: "qna_file_too_large",
  UPLOAD_RATE_LIMITED: "qna_upload_rate_limited",
  FILE_CONTENT: "qna_file_content",
  FILE_MISSING: "qna_file_missing",
  FILE_CHECK_UNAVAILABLE: "qna_file_check_unavailable",
  RECORD_BOOK: "qna_record_book",
} as const;

/** 형식이 빈 파일은 화면이 확장자로 형식을 채워 보낸다. 허용 형식, 확장자 짝, 크기는 checkUploadFile 로 본다. */
export const uploadUrlBody = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().trim().toLowerCase(),
  byteSize: z.int().positive(),
});

export const uploadUrlResponse = z.object({
  attachmentId: z.string(),
  path: z.string(),
  token: z.string(),
  signedUrl: z.string(),
});

/** DELETE /api/qna/uploads/:id, GET /api/qna/attachments/:id 의 경로. */
export const uploadIdParams = z.object({ id: z.guid() });

/** 첨부 내려받기 응답. 짧은 서명 URL 하나다. */
export const attachmentUrlSchema = z.object({ url: z.string() });

function isQnaMime(value: string): value is QnaMime {
  return (QNA_MIME_TYPES as readonly string[]).includes(value);
}

/** 업로드 신고값 검사. 문제가 없으면 null. */
export function checkUploadFile(file: UploadUrlBody): UploadFileError | null {
  if (!isQnaMime(file.mimeType)) return QNA_UPLOAD_ERROR.FILE_TYPE;
  if (hasStudentRecordName(file.fileName)) return QNA_UPLOAD_ERROR.RECORD_BOOK;
  const dot = file.fileName.lastIndexOf(".");
  const extension = dot < 0 ? "" : file.fileName.slice(dot + 1).toLowerCase();
  if (!EXTENSIONS[file.mimeType].includes(extension)) {
    return QNA_UPLOAD_ERROR.FILE_TYPE;
  }
  if (file.byteSize > QNA_FILE_MAX_BYTES) {
    return QNA_UPLOAD_ERROR.FILE_TOO_LARGE;
  }
  return null;
}

/** 저장하는 원래 파일 이름. 경로 문자(/, \\)와 제어, 서식 문자(Cc, Cf)를 지우고, 길면 확장자를 남기고 앞을 자른다. */
export function cleanFileName(name: string): string {
  const cleaned = name.replace(/[/\\\p{Cc}\p{Cf}]/gu, "").trim();
  if (cleaned.length <= QNA_FILE_NAME_MAX) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const extension = dot > 0 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, QNA_FILE_NAME_MAX - extension.length) + extension;
}
