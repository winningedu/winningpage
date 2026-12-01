// 대입모집요강 공개 연도 조회. 서버 라우트(GET /api/admission/active-year)가 app_settings.admission_active_year 를 읽는다.
//
// 공개 노출 연도는 관리자가 명시적으로 지정한다(최신 연도 자동 노출 금지 — 준비 중인 데이터가
// 조기 노출되는 것을 막기 위함, 2026-08-06 "연도별 관리" 도입 결정).

import { api } from "@/lib/http/client";
import { activeYearResponse } from "../../shared/admission-public/settings.js";

const DEFAULT_ADMISSION_ACTIVE_YEAR = 2027;

/**
 * 현재 공개 노출 중인 모집요강 연도를 조회한다. 설정값이 없거나(서버 404) 조회 자체가 실패하면 조용히
 * DEFAULT_ADMISSION_ACTIVE_YEAR로 폴백한다 — 이 함수가 던지면 공개 페이지 전체가 죽으므로,
 * 설정 조회 실패가 노출 중단으로 이어지면 안 된다.
 */
export async function getAdmissionActiveYear(
  signal?: AbortSignal,
): Promise<number> {
  try {
    const { year } = await api
      .get("admission/active-year", { signal })
      .json(activeYearResponse);
    return year;
  } catch {
    return DEFAULT_ADMISSION_ACTIVE_YEAR;
  }
}
