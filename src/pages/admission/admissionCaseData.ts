import { formatDate as formatInstantDate } from "@/lib/time/format";
import {
  type AdmissionCaseLogoRow,
  type AdmissionPostRow,
  CASE_CATEGORIES,
  type CaseCategory,
} from "../../../shared/board/admission-cases.js";

export type { AdmissionCaseLogoRow, AdmissionPostRow, CaseCategory };
export { CASE_CATEGORIES };

interface HeroScopeConfig {
  heroLabel: string;
}

export const CATEGORY_LABELS: Record<CaseCategory, string> = {
  susi: "수시",
  jungsi: "정시",
};

/**
 * 히어로 scope — 코드는 공용, 데이터는 **테이블 자체가 다르다**.
 * 대학 로고 스트립(admission_case_logos)은 scope와 무관하게 두 페이지가 공유한다
 * (시안 실측 결과 로고 12종·1행 7개/2행 5개 배치가 완전히 동일).
 */
// 기본 scope 설정 — Record 인덱스 접근으로 되짚으면 undefined 가능 타입이 되므로
// 폴백용으로 별도 상수를 먼저 만들어 둔다(DEFAULT_HERO_SCOPE_CONFIG 참고).
// 합격률 폴백 수치는 두지 않는다(QA 시트 2026-08-21 확정) — 하드코딩 폴백이
// 특목고 페이지에 수시정시와 동일한 가짜 수치를 노출시킨 원인이었다. 숫자는
// 각 scope의 DB 테이블 값만 신뢰하고, 없으면 아예 렌더하지 않는다.
const DEFAULT_HERO_SCOPE_ENTRY: HeroScopeConfig = {
  heroLabel: "목표 대학 합격률",
};

export const HERO_SCOPES: Record<string, HeroScopeConfig> = {
  "susi-jungsi": DEFAULT_HERO_SCOPE_ENTRY,
  "special-highschool": {
    heroLabel: "목표 특목고 합격률",
  },
};

export const DEFAULT_HERO_SCOPE = "susi-jungsi";
export const DEFAULT_HERO_SCOPE_CONFIG: HeroScopeConfig =
  DEFAULT_HERO_SCOPE_ENTRY;

/**
 * admission_posts.image_urls(jsonb/string/array 혼재) → 문자열 배열로 정규화.
 * columnData.js normalizeImageUrls 이식.
 */
// row 파라미터는 Pick<AdmissionPostRow,...>(전부 optional인 "약한 타입")
// 대신 인덱스 시그니처로 둔다 — 이 함수는 admission_posts 외에 다른 화면
// (다른 배치가 소유한 row 타입, 예: AdmissionCaseCard의 AdmissionCaseRow)의
// 조회 결과도 그대로 받는다. 전부 optional인 타입끼리는 구조적으로 호환
// 되더라도 TS의 weak-type 검사가 "공통 속성 없음"(TS2559)으로 오판하는데,
// 인덱스 시그니처 타입은 그 검사 대상에서 제외된다.
export function normalizeImageUrls(
  row: Record<string, unknown> | null | undefined,
): string[] {
  const value = row?.image_urls;
  if (Array.isArray(value)) return value;
  if (!value) return [];

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : value ? [value] : [];
    } catch {
      return value ? [value] : [];
    }
  }

  return [];
}

export function getThumbnailUrl(
  row: Record<string, unknown> | null | undefined,
): string {
  return normalizeImageUrls(row)[0] || (row?.image_url as string) || "";
}

export function formatDate(value: unknown): string {
  if (!value) return "";
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return formatInstantDate(date);
}

/**
 * 합격률 평균(소수 첫째 자리 반올림). 어드민 요약값과 동일한 계산.
 * @param {Array<{ rate: number | string }>} rates
 * @returns {number}
 */
export function computeAcceptanceAverage(
  rates: { rate: number | string }[] | null | undefined,
): number {
  const list = (rates || []).filter((row) =>
    Number.isFinite(Number(row?.rate)),
  );
  if (list.length === 0) return 0;
  const sum = list.reduce((acc, row) => acc + Number(row.rate), 0);
  return Math.round((sum / list.length) * 10) / 10;
}
