// app_settings(key text, value jsonb) 공용 리더 — 서버 라우트(GET /api/admission/app-setting)가 허용한 키만 읽는다.
// admissionSettings.ts 는 "연도" 전용(실패 시 상수 폴백)이라 범용 boolean 조회는 여기 별도로 둔다.

import { api } from "@/lib/http/client";
import {
  appSettingResponse,
  type PUBLIC_SETTING_KEYS,
} from "../../shared/admission-public/settings.js";

function toBoolOrNull(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/**
 * app_settings에서 boolean 값을 조회한다. 행이 없거나, 조회 자체가 실패하거나,
 * 값이 boolean(또는 "true"/"false" 문자열)으로 해석되지 않으면 null을 돌려준다
 * — admissionSettings.ts의 연도 조회와 달리 여기서는 폴백 상수를 두지 않는다
 * (호출부가 "미확인은 차단"으로 해석해야 하는 게이트 값이라, 조용히 어느 한쪽으로
 * 접으면 안 된다).
 */
export async function getAppSettingBool(
  key: (typeof PUBLIC_SETTING_KEYS)[number],
  signal?: AbortSignal,
): Promise<boolean | null> {
  try {
    const { value } = await api
      .get("admission/app-setting", { searchParams: { key }, signal })
      .json(appSettingResponse);
    return toBoolOrNull(value);
  } catch {
    return null;
  }
}
