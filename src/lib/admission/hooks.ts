// 입시 공개 읽기(/api/admission/*)의 react-query 훅. 응답은 shared/admission-public 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  activeYearResponse,
  appSettingResponse,
  type PUBLIC_SETTING_KEYS,
} from "../../../shared/admission-public/settings.js";
import { api } from "../http/client";

const ONCE = { refetchOnWindowFocus: false, retry: false } as const;

function toBoolOrNull(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/**
 * 대입모집요강 공개 연도. 설정값이 없거나(서버 404) 조회 자체가 실패하면 data 가 없다.
 * 호출한 화면이 자기 기본 연도로 그린다(이 조회가 실패해도 공개 페이지가 죽으면 안 된다).
 */
export function useAdmissionActiveYear() {
  return useQuery({
    queryKey: ["admission", "active-year"],
    queryFn: ({ signal }) =>
      api.get("admission/active-year", { signal }).json(activeYearResponse),
    select: ({ year }) => year,
    ...ONCE,
  });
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

/** 설정을 읽는 동안은 undefined 다. */
export function useAppSettingBool(key: (typeof PUBLIC_SETTING_KEYS)[number]) {
  return useQuery({ ...appSettingBoolQuery(key), ...ONCE });
}
