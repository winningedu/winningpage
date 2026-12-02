// 멘토 지원서 증빙 파일 업로드 주소 발급 계약. POST /api/mentor-apply-upload-url 의 요청, 응답 스키마와 실패 code.
// 휴대폰 인증, 파일 항목의 실패 code 는 mentor-apply.ts 의 MENTOR_APPLY_ERROR 와 같다.

import { z } from "zod";

export const UPLOAD_URL_ERROR = {
  COOLDOWN: "cooldown",
  PHONE_HOURLY_LIMIT: "phone_hourly_limit",
  UPLOAD_URL_FAILED: "upload_url_failed",
} as const;

// 값의 모양은 서버가 손으로 본다. 항목마다 reason 과 문구가 달라 zod 모양으로는 그 순서와 문구를 지킬 수 없다.
export const mentorApplyUploadUrlBody = z.unknown();

export const mentorApplyUploadUrlResponseSchema = z.looseObject({
  path: z.string(),
  token: z.string(),
  signedUrl: z.string(),
});
