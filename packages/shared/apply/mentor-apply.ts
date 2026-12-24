// 멘토 지원서 제출 계약. POST /api/mentor-apply 의 요청, 응답 스키마와 실패 code.
// 오류는 problem 이고 code 는 브라우저가 비교하는 값이다. 문구는 detail 로 간다.
// 어느 항목 문제인지(field)와 다시 시도할 수 있는 초(retry_after)는 problem 의 확장 멤버로 실린다.

import { z } from "zod";

export const MENTOR_APPLY_ERROR = {
  INVALID_CONTENT_TYPE: "invalid_content_type",
  PAYLOAD_TOO_LARGE: "payload_too_large",
  INVALID_PAYLOAD: "invalid_payload",
  INVALID_PHONE: "invalid_phone",
  CLIENT_IP_MISSING: "client_ip_missing",
  SUBMIT_COOLDOWN: "submit_cooldown",
  PHONE_DAILY_LIMIT: "phone_daily_limit",
  IP_HOURLY_LIMIT: "ip_hourly_limit",
  IP_DAILY_LIMIT: "ip_daily_limit",
  MISSING_FIELD: "missing_field",
  TOO_LONG: "too_long",
  INVALID_FIELD: "invalid_field",
  INVALID_OPTION: "invalid_option",
  AGREEMENT_REQUIRED: "agreement_required",
  PHONE_NOT_VERIFIED: "phone_not_verified",
  PHONE_VERIFICATION_EXPIRED: "phone_verification_expired",
  FILE_REQUIRED: "file_required",
  INVALID_FILE_PATH: "invalid_file_path",
  FILE_NOT_UPLOADED: "file_not_uploaded",
  FILE_TYPE_NOT_ALLOWED: "file_type_not_allowed",
  FILE_TOO_LARGE: "file_too_large",
  UNKNOWN: "unknown",
} as const;

// 본문 전체를 손으로 본다. 항목마다 reason 과 문구가 달라 zod 모양으로는 그 순서와 문구를 지킬 수 없다.
export const mentorApplyBody = z.unknown();

export const mentorApplyResponseSchema = z.looseObject({
  application_id: z.string(),
});

/** 실패 problem 이 싣는 확장 멤버. 둘 다 없을 수 있다. */
export const mentorApplyProblemExtraSchema = z.looseObject({
  field: z.string().optional(),
  retry_after: z.number().optional(),
});
