// app_settings(key text, value jsonb) 공용 리더. 서버 라우트(GET /api/admission/app-setting)가 허용한 키만 읽는다.
// 훅이 아닌 곳(라우트 미들웨어)이 queryClient.fetchQuery 로 읽는다. 화면은 apps/web/src/lib/admission/hooks.ts 의 useAppSettingBool 을 쓴다.

import type { PUBLIC_SETTING_KEYS } from "@winning/shared/admission-public/settings.js";
import { appSettingBoolQuery } from "@/lib/admission/appSetting";
import { queryClient } from "@/lib/queryClient";

/**
 * app_settings에서 boolean 값을 조회한다. 행이 없거나, 조회 자체가 실패하거나,
 * 값이 boolean(또는 "true"/"false" 문자열)으로 해석되지 않으면 null을 돌려준다
 * (호출부가 "미확인은 차단"으로 해석해야 하는 게이트 값이라, 조용히 어느 한쪽으로
 * 접으면 안 된다).
 */
export function getAppSettingBool(
  key: (typeof PUBLIC_SETTING_KEYS)[number],
): Promise<boolean | null> {
  return queryClient.fetchQuery(appSettingBoolQuery(key));
}
