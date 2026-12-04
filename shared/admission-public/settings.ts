// 공개 화면이 읽는 app_settings 계약. 정책 app_settings_public_read 는 모든 열 행을 anon 에 주지만(USING true),
// 이 라우트는 화면이 읽는 키만 연다(더 좁다).

import { z } from "zod";

export const PUBLIC_SETTING_KEYS = [
  "signup_enabled",
  "qna_board_enabled",
] as const;

/** GET /api/admission/app-setting?key= : 행이 없으면 value 는 null. 해석은 호출한 쪽이 한다. */
export const appSettingQuery = z.object({
  key: z.enum(PUBLIC_SETTING_KEYS),
});

export const appSettingResponse = z.object({ value: z.unknown() });

/** GET /api/admission/active-year : 대입모집요강 공개 연도(app_settings.admission_active_year). 값이 없거나 숫자가 아니면 404. */
export const activeYearResponse = z.object({ year: z.number() });
