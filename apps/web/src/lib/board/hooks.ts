// 게시판, 칼럼 공개 읽기(/api/board/*)의 react-query 훅. 응답은 packages/shared/board 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { browserTimeZone, isValidTimeZone } from "@winning/core/time/zone.js";
import {
  acceptanceRatesResponse,
  admissionCaseLogosResponse,
  admissionCaseResponse,
  admissionCasesResponse,
  type SpecialHsType,
  specialHighschoolCasesResponse,
} from "@winning/shared/board/admission-cases.js";
import {
  columnCategoriesResponse,
  columnResponse,
  columnsResponse,
} from "@winning/shared/board/columns.js";
import {
  type BoardTable,
  boardRowsResponse,
  type boardViewBody,
  boardViewResponse,
} from "@winning/shared/board/rows.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { useQueryErrorLog } from "@/lib/site/hooks";

interface Gate {
  enabled?: boolean;
}

const ONCE = { refetchOnWindowFocus: false, retry: false } as const;

/** 회사소식, 공지사항 활성 글 전량. */
export function useBoardRows(table: BoardTable, { enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["board", "rows", table],
    queryFn: ({ signal }) =>
      api
        .get("board/rows", { searchParams: { source: table }, signal })
        .json(boardRowsResponse),
    enabled,
    ...ONCE,
  });
}

/** 칩 목록(전체 제외) 읽기 옵션. 훅이 아닌 곳(어드민 선택지)은 queryClient.fetchQuery 로 같은 옵션을 쓴다. */
export function columnCategoriesQuery() {
  return queryOptions({
    queryKey: ["board", "column-categories"],
    queryFn: ({ signal }) =>
      api
        .get("board/column-categories", { signal })
        .json(columnCategoriesResponse),
  });
}

/** 칩 목록(전체 제외). 불러오는 동안과 조회 실패 시에는 빈 배열이라 전체만 보인다. */
export function useColumnCategories(): string[] {
  const { data, error } = useQuery({ ...columnCategoriesQuery(), ...ONCE });
  useQueryErrorLog(error, "교육칼럼 카테고리 조회 실패:");
  return data?.items ?? [];
}

/** 활성 칼럼 전량 최신순. */
export function useColumns() {
  return useQuery({
    queryKey: ["board", "columns"],
    queryFn: ({ signal }) =>
      api.get("board/columns", { signal }).json(columnsResponse),
    ...ONCE,
  });
}

/**
 * 조회수 +1(1일 1회 IP 기반 중복 방지는 서버 책임).
 * 조회수는 부가 기능이므로 **절대 throw 하지 않는다.** 서버 미배포, 권한 부족, 네트워크 실패 어느 경우에도
 * 상세 화면 렌더를 막으면 안 된다. 조용히 삼키되 console.warn 은 남긴다.
 */
export function useIncrementBoardView() {
  return useMutation({
    mutationFn: async ({
      table,
      id,
    }: {
      table: z.output<typeof boardViewBody>["source"];
      id: string | number | null | undefined;
    }) => {
      if (!id) {
        console.warn("조회수 증가 건너뜀: 잘못된 인자", { table, id });
        return;
      }
      // 하루 1회 집계의 하루는 보는 사람의 시간대 기준이다. 시간대를 못 얻으면 DB 가 거절하므로 호출하지 않는다.
      const timeZone = browserTimeZone();
      if (!isValidTimeZone(timeZone)) {
        console.warn("조회수 증가 건너뜀: 잘못된 시간대", { timeZone });
        return;
      }
      // 서버가 보는 사람의 IP 와 UA 로 하루 1회 중복을 막고, 시간대는 X-Time-Zone 헤더가 싣는다.
      await api
        .post("board/view", { json: { source: table, id: String(id) } })
        .json(boardViewResponse);
    },
    onError: (err) => console.warn("조회수 증가 실패(무시):", err),
  });
}

/** 칼럼 한 건. 없거나 비활성이면 서버가 404 를 주고 그것은 "글 없음"(null)이다. id 가 없으면 읽지 않는다. */
export function useColumn(id: string | number | undefined) {
  const query = useQuery({
    queryKey: ["board", "column", id === undefined ? null : String(id)],
    queryFn: async ({ signal }) => {
      try {
        const { item } = await api
          .get("board/column", { searchParams: { id: String(id) }, signal })
          .json(columnResponse);
        return item;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    enabled: id !== undefined,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "교육칼럼 상세 조회 실패:");
  return query;
}

/** 합격사례 목록. category 가 없으면 수시와 정시를 함께 읽는다. enabled 가 거짓이면 읽지 않는다. */
export function useAdmissionCases(
  category?: string,
  { enabled = true }: Gate = {},
) {
  const query = useQuery({
    queryKey: ["board", "admission-cases", category ?? null],
    queryFn: ({ signal }) =>
      api
        .get("board/admission-cases", {
          searchParams: category === undefined ? {} : { category },
          signal,
        })
        .json(admissionCasesResponse),
    enabled,
    ...ONCE,
  });
  useQueryErrorLog(
    query.error,
    category === undefined ? "합격사례 통합 조회 실패:" : "합격사례 조회 실패:",
  );
  return query;
}

/** 합격사례 한 건. 없거나 비활성이면 서버가 404 를 주고 그것은 "글 없음"(null)이다. id 가 비면 읽지 않는다. */
export function useAdmissionCase(id: string | undefined) {
  const query = useQuery({
    queryKey: ["board", "admission-case", id ?? null],
    queryFn: async ({ signal }) => {
      try {
        const { item } = await api
          .get("board/admission-case", {
            searchParams: { id: id ?? "" },
            signal,
          })
          .json(admissionCaseResponse);
        return item;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    enabled: Boolean(id),
    ...ONCE,
  });
  useQueryErrorLog(query.error, "합격사례 상세 조회 실패:");
  return query;
}

/** 노출 중인 연도별 합격률. 폴백 수치는 없다. */
export function useAcceptanceRates(
  scope: string,
  { enabled = true }: Gate = {},
) {
  const query = useQuery({
    queryKey: ["board", "acceptance-rates", scope],
    queryFn: ({ signal }) =>
      api
        .get("board/acceptance-rates", { searchParams: { scope }, signal })
        .json(acceptanceRatesResponse),
    enabled,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "연도별 합격률 조회 실패:");
  return query;
}

/** 히어로 대학 로고 스트립. 폴백 로고는 없다. */
export function useAdmissionCaseLogos({ enabled = true }: Gate = {}) {
  const query = useQuery({
    queryKey: ["board", "admission-case-logos"],
    queryFn: ({ signal }) =>
      api
        .get("board/admission-case-logos", { signal })
        .json(admissionCaseLogosResponse),
    enabled,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "합격 대학 로고 조회 실패:");
  return query;
}

/** 특목고 합격사례 한 쪽. 새 쪽이 올 때까지 이전 쪽을 둔다. */
export function useSpecialHighschoolCases(page: number, type?: SpecialHsType) {
  const query = useQuery({
    queryKey: ["board", "special-highschool-cases", type ?? null, page],
    queryFn: ({ signal }) =>
      api
        .get("board/special-highschool-cases", {
          searchParams: { page, ...(type && { type }) },
          signal,
        })
        .json(specialHighschoolCasesResponse),
    placeholderData: keepPreviousData,
    ...ONCE,
  });
  useQueryErrorLog(query.error, "특목고 합격사례 조회 실패:");
  return query;
}
