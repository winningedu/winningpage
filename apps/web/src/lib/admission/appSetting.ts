// app_settings 의 boolean 값 읽기 옵션. 훅(hooks.ts)과 훅이 아닌 곳(apps/web/src/lib/appSettings.ts, 라우트 미들웨어)이 함께 쓴다.
// 입결 집계 같은 무거운 모듈을 끌어오지 않도록 훅 파일과 따로 둔다.

import { queryOptions } from "@tanstack/react-query";
import {
  appSettingResponse,
  type PUBLIC_SETTING_KEYS,
} from "@winning/shared/admission-public/settings.js";
import { api } from "@/lib/http/client";

function toBoolOrNull(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/**
 * app_settings 의 boolean 값 읽기 옵션. 행이 없거나, 조회 자체가 실패하거나,
 * 값이 boolean(또는 "true"/"false" 문자열)으로 해석되지 않으면 null 이다.
 * 폴백 상수를 두지 않는다(호출부가 "미확인은 차단"으로 해석해야 하는 게이트 값이다).
 * 훅이 아닌 곳(라우트 미들웨어)은 queryClient.fetchQuery 로 같은 옵션을 쓴다.
 */
export function appSettingBoolQuery(key: (typeof PUBLIC_SETTING_KEYS)[number]) {
  return queryOptions({
    queryKey: ["admission", "app-setting", key],
    queryFn: async ({ signal }): Promise<boolean | null> => {
      try {
        const { value } = await api
          .get("admission/app-setting", { searchParams: { key }, signal })
          .json(appSettingResponse);
        return toBoolOrNull(value);
      } catch (error) {
        if (signal.aborted) throw error;
        return null;
      }
    },
  });
}
