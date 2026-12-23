import type {
  DepartmentIndexRow,
  TrendingDepartmentRow,
  UniversityIndexRow,
} from "@winning/shared/admission-public/results.js";
import { useCallback } from "react";
import {
  useResultDepartments,
  useResultTrending,
  useResultUniversities,
} from "@/lib/admission/hooks";

// 페칭 규율은 AdmissionGuidelines.jsx와 같다. 리소스별 xxx/xxxLoading/xxxError 3-state,
// 실패 시 빈 배열 + 재시도. 조회는 apps/web/src/lib/admission/hooks.ts 의 react-query 훅이 맡는다.
const NO_UNIVERSITIES: UniversityIndexRow[] = [];
const NO_DEPARTMENTS: DepartmentIndexRow[] = [];
const NO_TRENDING: TrendingDepartmentRow[] = [];

// Q1 - 대학 목록.
// skip: 상세 뷰(딥링크 ?u=&d=)로 바로 진입해 검색 뷰가 렌더조차 안 될 때 호출을 막는다.
export function useSusiUniversities(skip: boolean) {
  const query = useResultUniversities({ enabled: !skip });
  const { refetch } = query;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    universities: query.data ?? NO_UNIVERSITIES,
    loading: query.isPending || query.isFetching,
    error: query.isError && !query.isFetching,
    retry,
  };
}

// Q2 - 모집단위 목록 (대학 선택 시). universityKey가 비어 있으면 읽지 않고 빈 목록이다.
export function useSusiDepartments(universityKey: string, skip: boolean) {
  const active = !skip && universityKey !== "";
  const query = useResultDepartments(universityKey, { enabled: active });
  const { refetch } = query;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    departments: active ? (query.data ?? NO_DEPARTMENTS) : NO_DEPARTMENTS,
    // 목록은 react-query 가 universityKey 별로 따로 들고 있어 항상 지금 키의 목록이다
    // (키가 바뀐 직후에는 loading 이고 목록은 비어 있다). 소비처가 키 일치를 확인하는 자리라 값은 그대로 돌려준다.
    departmentsKey: universityKey,
    loading: active && (query.isPending || query.isFetching),
    error: active && query.isError && !query.isFetching,
    retry,
  };
}

// Q4 - 지금 뜨고 있는 학과. 실패하면 섹션을 통째로 감춘다(부가 정보라 에러 UI를 띄우지 않는다).
// 반환 shape은 위 두 훅과 통일해 { trending }으로 감싼다. loading/error가 없는 건
// 의도된 설계 차이(에러 UI 없음)다.
export function useTrendingDepartments(skip: boolean) {
  const query = useResultTrending({ enabled: !skip });
  return { trending: query.data?.items ?? NO_TRENDING };
}
