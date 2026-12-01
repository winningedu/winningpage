// 입시 공개 읽기(/api/admission/*)의 react-query 훅. 응답은 shared/admission-public 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  guidelineResourceIndexResponse,
  guidelineResourceResponse,
  guidelineUniversitiesResponse,
} from "../../../shared/admission-public/guidelines.js";
import {
  type DepartmentIndexRow,
  resultDepartmentsResponse,
  resultRowsResponse,
  resultTrendingResponse,
  resultUniversitiesResponse,
  type UniversityIndexRow,
} from "../../../shared/admission-public/results.js";
import {
  activeYearResponse,
  appSettingResponse,
  type PUBLIC_SETTING_KEYS,
} from "../../../shared/admission-public/settings.js";
import {
  universityDepartmentsResponse,
  universitySearchResponse,
} from "../../../shared/admission-public/university-search.js";
import {
  type AdmissionResultRow,
  collectFallbackAdmissionTracks,
  RESULT_YEARS,
} from "../admissionResults";
import { groupByUniversity } from "../goal/universitySearch";
import { api } from "../http/client";
import { useQueryErrorLog } from "../site/hooks";

interface Gate {
  enabled?: boolean;
}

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

const TRENDING_LIMIT = 12;

// 한글 가나다 정렬. 명세 §8.1이 요구하는 정렬 기준은 localeCompare(q, 'ko')인데
// PostgREST의 .order()는 DB collation(Supabase 기본 en_US.UTF-8)을 타므로 둘이
// 항상 같지 않다. 한글, 영문, 숫자가 섞인 모집단위명("AI융합학부" / "10번대학" 등)에서
// 순서가 갈린다. 서버 정렬은 응답을 결정적으로 만드는 용도로 그대로 두고,
// 화면에 나가는 최종 순서는 여기서 한 번 더 잡는다.
// 대상 규모가 대학 202행 / 모집단위는 대학당 수십 행이라 클라이언트 재정렬 비용은 무시할 수준.
function sortByKoreanName<T extends Record<string, unknown>>(
  rows: T[],
  field: string,
): T[] {
  return [...rows].sort((a, b) =>
    String(a?.[field] ?? "").localeCompare(String(b?.[field] ?? ""), "ko"),
  );
}

// screening_category 컬럼이 없거나(null) 매핑 밖 값이라 전형명 정규식 추론으로
// 대신 분류된 행을 감시한다. 정상적으로 분류된 행(예: 일반)까지 이 경고에 잡히면
// 신호가 노이즈가 되므로, screening_category 컬럼값을 그대로 신뢰한 행은 제외하고
// fallback을 실제로 탄 행만 모은다(src/lib/admissionResults collectFallbackAdmissionTracks 참고).
function warnUnclassifiedAdmissionTypes(rows: AdmissionResultRow[]) {
  if (!import.meta.env?.DEV) return;
  const fallback = collectFallbackAdmissionTracks(rows);
  if (fallback.length === 0) return;
  console.warn(
    "[admission-results] screening_category 누락, 전형명 추론으로 분류함:",
    fallback,
  );
}

/**
 * 입결 대학 목록(가나다순). 이 뷰는 필터가 없어 43,170행 전량을 집계한다.
 * 결과는 202행뿐이라 전송량은 12KB 정도고, 검색 뷰가 뜰 때 한 번만 읽는다.
 */
export function useResultUniversities({ enabled = true }: Gate = {}) {
  const query = useQuery({
    queryKey: ["admission", "result-universities"],
    queryFn: async ({ signal }): Promise<UniversityIndexRow[]> => {
      const { items } = await api
        .get("admission/result-universities", { signal })
        .json(resultUniversitiesResponse);
      return sortByKoreanName(items, "university_name");
    },
    enabled,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "대학 목록 조회 실패:");
  return query;
}

/**
 * 대학의 모집단위 목록(가나다순). tracks 가 null 인 행(main_track 이 전부 null)은
 * 빈 배열로 바꿔 호출부가 tracks.join(...)을 그냥 쓸 수 있게 한다.
 * universityKey 가 비어 있으면 읽지 않는다.
 */
export function useResultDepartments(
  universityKey: string,
  { enabled = true }: Gate = {},
) {
  const query = useQuery({
    queryKey: ["admission", "result-departments", universityKey],
    queryFn: async ({ signal }): Promise<DepartmentIndexRow[]> => {
      const { items } = await api
        .get("admission/result-departments", {
          searchParams: { universityKey },
          signal,
        })
        .json(resultDepartmentsResponse);
      return sortByKoreanName(items, "department_name").map((row) => ({
        ...row,
        tracks: row.tracks ?? [],
      }));
    },
    enabled: enabled && universityKey !== "",
    ...ONCE,
  });
  useQueryErrorLog(query.error, "모집단위 목록 조회 실패:");
  return query;
}

/**
 * 모집단위 한 곳의 입결 원본 행. 연도 축(RESULT_YEARS) 밖의 행이 섞여 들어오면 표 셀에는
 * 안 그려지는데 집계에는 들어가 검산이 안 맞는 사고가 나서 조회 단계에서 1차로 거른다.
 * 대학과 모집단위 키가 모두 있을 때만 읽는다. 탭 전환은 재요청하지 않는다.
 */
export function useResultRows(
  universityKey: string | null | undefined,
  departmentKey: string | null | undefined,
  { enabled = true }: Gate = {},
) {
  const query = useQuery({
    queryKey: ["admission", "result-rows", universityKey, departmentKey],
    queryFn: async ({ signal }): Promise<AdmissionResultRow[]> => {
      const { items } = await api
        .get("admission/result-rows", {
          searchParams: {
            universityKey: universityKey ?? "",
            departmentKey: departmentKey ?? "",
            years: RESULT_YEARS.join(","),
          },
          signal,
        })
        .json(resultRowsResponse);
      // 서버는 13열 행을 그대로 주고 모양은 AdmissionResultRow 가 정한다(인덱스 시그니처라 그대로 받는다). 저장된 행이라 다시 파싱하지 않는다(A2).
      warnUnclassifiedAdmissionTypes(items);
      return items;
    },
    enabled: enabled && Boolean(universityKey) && Boolean(departmentKey),
    ...ONCE,
  });
  useQueryErrorLog(query.error, "입결 상세 조회 실패:");
  return query;
}

/** 지금 뜨고 있는 학과. 결과가 비어 있으면 호출부는 섹션 전체를 그리지 않는다. */
export function useResultTrending({ enabled = true }: Gate = {}) {
  const query = useQuery({
    queryKey: ["admission", "result-trending", TRENDING_LIMIT],
    queryFn: ({ signal }) =>
      api
        .get("admission/result-trending", {
          searchParams: { limit: TRENDING_LIMIT },
          signal,
        })
        .json(resultTrendingResponse),
    enabled,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "뜨고 있는 학과 조회 실패:");
  return query;
}

/**
 * 모집요강 목록의 경량 뷰(자료 URL 존재 여부 불리언만). 본문 select('*')는 218행 합계 5MB+ 응답으로
 * statement timeout(57014)을 유발했다. 본문은 모달을 열 때 guidelineResourceQuery 로 id 기준 on-demand 조회한다.
 */
export function useGuidelineResourceIndex(year: number) {
  const query = useQuery({
    queryKey: ["admission", "guideline-resource-index", year],
    queryFn: ({ signal }) =>
      api
        .get("admission/guideline-resource-index", {
          searchParams: { year },
          signal,
        })
        .json(guidelineResourceIndexResponse),
    ...ONCE,
  });
  useQueryErrorLog(query.error, "입시자료 URL 조회 실패:");
  return query;
}

/** 모집요강 대학 목록. */
export function useGuidelineUniversities() {
  const query = useQuery({
    queryKey: ["admission", "guideline-universities"],
    queryFn: ({ signal }) =>
      api
        .get("admission/guideline-universities", { signal })
        .json(guidelineUniversitiesResponse),
    ...ONCE,
  });
  useQueryErrorLog(query.error, "대학 목록 조회 실패:");
  return query;
}

/** 모달을 열 때 그 칸에 필요한 열만 id 로 읽는 옵션. 클릭 시점의 읽기라 queryClient.fetchQuery 로 쓴다. */
export function guidelineResourceQuery(id: string, columns: string) {
  return queryOptions({
    queryKey: ["admission", "guideline-resource", id, columns],
    queryFn: ({ signal }) =>
      api
        .get("admission/guideline-resource", {
          searchParams: { id, columns },
          signal,
        })
        .json(guidelineResourceResponse),
  });
}

/**
 * 대학명 부분 일치 검색(목표 대학 콤보박스). 검색어가 비면 읽지 않는다. 전체 목록을 훑는 요청을 만들지 않는다(전량 프리로드 금지).
 * 호출한 쪽이 입력을 디바운스해서 넘긴다.
 */
export function useUniversitySearch(term: string) {
  const trimmed = term.trim();
  const query = useQuery({
    queryKey: ["admission", "university-search", trimmed],
    queryFn: async ({ signal }) => {
      const { items } = await api
        .get("admission/university-search", {
          searchParams: { term: trimmed },
          signal,
        })
        .json(universitySearchResponse);
      return groupByUniversity(items);
    },
    enabled: trimmed !== "",
    ...ONCE,
  });
  useQueryErrorLog(query.error, "[universitySearch] 대학 검색 실패:");
  return query;
}

/**
 * 대학명 정확 일치의 학과 목록. 이미 선택된 대학(온보딩 재진입 등, 검색 결과에 없을 수 있다)의
 * 학과 셀렉트를 채울 때 쓴다. 이름이 비면 읽지 않는다.
 */
export function useUniversityDepartments(universityName: string) {
  const trimmed = universityName.trim();
  const query = useQuery({
    queryKey: ["admission", "university-departments", trimmed],
    queryFn: async ({ signal }) => {
      const { items } = await api
        .get("admission/university-departments", {
          searchParams: { name: trimmed },
          signal,
        })
        .json(universityDepartmentsResponse);
      return items;
    },
    enabled: trimmed !== "",
    ...ONCE,
  });
  useQueryErrorLog(query.error, "[universitySearch] 학과 목록 조회 실패:");
  return query;
}
