import {
  skipToken,
  type UseQueryResult,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo, useRef } from "react";
import {
  deriveAdmissionTracks,
  deriveMainTracks,
  deriveSubjectReflections,
  NO_SUBJECT_REFLECTION_LABEL,
} from "@/lib/diagnosisAdmissionCascade";
import {
  ADMISSION_FETCH_ERROR,
  fetchAdmissionCuts,
} from "@/lib/diagnosisAdmissionCuts";
// admissionResultsQueries.js(다른 세션 소유, recruitment_period 필터가 새 스키마에서 깨져 있다)를
// 재사용하지 않는다. diagnosisAdmissionMasterQueries.js 헤더 주석 참고.
import {
  fetchAdmissionDepartments,
  fetchAdmissionTrackRows,
  fetchAdmissionUniversities,
} from "@/lib/diagnosisAdmissionMasterQueries";

// diagnosisAdmissionMasterQueries.ts의 UniversityRow/DepartmentRow가 집계 뷰
// 컬럼이라 string | null이다(그쪽 주석 참고), 그 셰이프를 그대로 좁혀 받는다.
interface UniversityRow {
  university_key: string | null;
  university_name: string | null;
}

interface DepartmentRow {
  department_key: string | null;
  department_name: string | null;
}

interface TrackRow {
  result_year: number;
  main_track?: string | null;
  admission_track?: string | null;
  subject_reflection?: string | null;
  grade_50?: number | null;
  grade_70?: number | null;
}

interface Resource<T> {
  data: T[];
  loading: boolean;
  error: unknown;
}

export interface CascadeValue {
  university?: string;
  department?: string;
  admissionType?: string;
  detailType?: string;
  subjectReflection?: string;
}

interface CutsData {
  cut50: number | null;
  cut70: number | null;
  finalAvg: number | null;
  year: number;
}

const EMPTY_ROWS: never[] = [];

interface CutsTarget {
  universityKey: string;
  departmentKey: string;
  mainTrack: string;
  admissionTrack: string;
  subjectReflection: string | null;
}

interface RowsResult<T> {
  data: T[];
  error: unknown;
}

// 조회 실패는 { data, error } 값으로 오므로 던져서 react-query 의 error 상태로 올린다.
async function unwrapRows<T>(pending: Promise<RowsResult<T>>): Promise<T[]> {
  const { data, error } = await pending;
  if (error) throw error;
  return data;
}

// 컷 조회 실패 센티널은 참조 비교로 가른다. 센티널을 query data 로 두면 구조 공유가 사본으로 바꿔 참조 동일성이 사라지므로
// 여기서 던져 error 상태(cutsError)로 올린다. 컷 객체나 null 만 data 가 된다.
async function loadCuts(
  target: CutsTarget,
  signal: AbortSignal,
): Promise<CutsData | null> {
  const result = await fetchAdmissionCuts(target, signal);
  if (result === ADMISSION_FETCH_ERROR) {
    throw new Error("admission cuts fetch failed");
  }
  return result && "cut50" in result ? result : null;
}

const cutsKey = (target: CutsTarget | null) =>
  ["diagnosis", "admission-cuts", target] as const;

// 입력마다 queryKey 가 달라 입력이 바뀌면 이전 결과는 보이지 않고 이전 요청은 취소된다.
const QUERY_OPTIONS = { retry: false, refetchOnWindowFocus: false } as const;

function toResource<T>(query: UseQueryResult<T[]>): Resource<T> {
  return {
    data: query.data ?? EMPTY_ROWS,
    loading: query.isFetching,
    // 재시도를 시작하면 이전 오류를 걷는다.
    error: query.isFetching ? null : query.error,
  };
}

/**
 * 학습진단 스텝5 q15(목표 대학 입결 조회) 캐스케이드가 필요로 하는 fetch 상태 전부를 소유한다
 * (B-1 확정, SurveyStepShell 이 옵션 5벌 + loading + error 를 소유하고 AnswerField 를 거쳐
 * CascadingSelect 로 내려보낸다).
 *
 * 대학/학과는 university_name/department_name **문자열 자체**가 답변 값이다(admissionQuery 캡션이
 * 그 문자열을 그대로 쓰므로 유지), university_key/department_key 는 이 훅 내부에서만 이름=키로
 * 되짚어 다음 단계 조회에 쓴다. 전형 유형(main_track)/세부 전형명(admission_track)/반영교과/영역
 * (subject_reflection)은 대학+학과 선택 시 한 번 받아온 Q3 원본 행에서 파생시킨다(추가 라운드트립 없음).
 *
 * @param {{ university?: string, department?: string, admissionType?: string, detailType?: string,
 *           subjectReflection?: string }} cascadeValue answers.q15 (없으면 빈 캐스케이드)
 * @returns {{ levels: Array, cuts: object|null, cutsError: boolean,
 *             admissionMeta: {year: number}|null,
 *             awaitCuts: () => Promise<{cuts: object|null, cutsError: boolean}> }}
 *
 * cutsError(F-22)는 '지금 못 불러왔다'(일시 오류)를 '이 조합은 원래 자료가 없다'(영구 부재)와
 * 가르는 유일한 신호다. 종전에는 둘이 전부 cuts=null 로 뭉개져 학생 화면이 같았고, 리포트는
 * 일시 오류에도 "공개된 입결 자료가 없어…"라고 **단정**하는 문장을 냈다.
 *
 * awaitCuts(G-1a)는 제출 직전 전용이다. cascadeComplete 직후 아직 fetch 가 안 끝난 채로 제출하면
 * cuts/cutsError state 가 둘 다 이전 값(대개 null/false)이라 '조회 미확정'이 '자료 영구 부재'로
 * 낙관 처리된다, 호출부는 cuts/cutsError 를 직접 읽는 대신 반드시 이 함수로 확정값을 기다린다.
 */
export function useAdmissionCascade(cascadeValue?: CascadeValue | null) {
  const value = cascadeValue ?? {};
  const queryClient = useQueryClient();

  // 대학 목록. 셸 마운트 1회 + 재시도 시.
  const universitiesQuery = useQuery({
    queryKey: ["diagnosis", "admission-universities"],
    queryFn: ({ signal }) => unwrapRows(fetchAdmissionUniversities(signal)),
    ...QUERY_OPTIONS,
  });
  const universities = toResource<UniversityRow>(universitiesQuery);
  // 대학 조회는 마운트 1회라, 최초 조회가 실패하면 다른 단계(학과, 전형)처럼 선택 변경으로 자연히 다시 호출될
  // 경로가 없다. 새로고침만이 유일한 복구였다. 명시적 재시도 경로를 둔다.
  const { refetch: refetchUniversities } = universitiesQuery;
  const retryUniversities = useCallback(() => {
    void refetchUniversities();
  }, [refetchUniversities]);

  const universityKey = useMemo(
    () =>
      universities.data.find((u) => u.university_name === value.university)
        ?.university_key ?? null,
    [universities.data, value.university],
  );

  // 학과 목록. 대학 선택 시.
  const departments = toResource<DepartmentRow>(
    useQuery({
      queryKey: ["diagnosis", "admission-departments", universityKey],
      queryFn: universityKey
        ? ({ signal }) =>
            unwrapRows(fetchAdmissionDepartments(universityKey, signal))
        : skipToken,
      ...QUERY_OPTIONS,
    }),
  );

  const departmentKey = useMemo(
    () =>
      departments.data.find((d) => d.department_name === value.department)
        ?.department_key ?? null,
    [departments.data, value.department],
  );

  // 전형 유형, 세부 전형명, 반영교과 파생용 원본 행. 학과 선택 시 1회. 이후 3단계 옵션을 전부
  // 이 응답 하나에서 파생시켜 추가 라운드트립을 늘리지 않는다.
  const trackRows = toResource<TrackRow>(
    useQuery({
      queryKey: ["diagnosis", "admission-tracks", universityKey, departmentKey],
      queryFn:
        universityKey && departmentKey
          ? ({ signal }) =>
              unwrapRows(
                fetchAdmissionTrackRows(universityKey, departmentKey, signal),
              )
          : skipToken,
      ...QUERY_OPTIONS,
    }),
  );

  const mainTrackOptions = useMemo(
    () => deriveMainTracks(trackRows.data),
    [trackRows.data],
  );
  const admissionTrackOptions = useMemo(
    () => deriveAdmissionTracks(trackRows.data, value.admissionType),
    [trackRows.data, value.admissionType],
  );
  const subjectReflectionCandidates = useMemo(
    () =>
      deriveSubjectReflections(
        trackRows.data,
        value.admissionType,
        value.detailType,
      ),
    [trackRows.data, value.admissionType, value.detailType],
  );

  // 5단째는 후보 2개 이상일 때만 화면에 묻는다(B-1 확정). 1개뿐이면 그 값을 그대로, 0개면 null 을 쓴다.
  const showSubjectReflectionLevel = subjectReflectionCandidates.length >= 2;
  const rawSubjectReflection = showSubjectReflectionLevel
    ? value.subjectReflection || null
    : (subjectReflectionCandidates[0] ?? null);
  // seam(fetchAdmissionCuts)은 DB 원본 의미(값 없음=null)를 받는다, UI 표시용 대체 라벨을 되돌린다.
  const resolvedSubjectReflection =
    rawSubjectReflection === NO_SUBJECT_REFLECTION_LABEL
      ? null
      : rawSubjectReflection;

  // 최종 컷 조회: 전형 유형+세부 전형명(+반영교과, 후보 2개 이상이면 그것까지)이 전부 정해지면 1회.
  const cutsTarget: CutsTarget | null =
    universityKey &&
    departmentKey &&
    value.admissionType &&
    value.detailType &&
    (!showSubjectReflectionLevel || value.subjectReflection)
      ? {
          universityKey,
          departmentKey,
          mainTrack: value.admissionType,
          admissionTrack: value.detailType,
          subjectReflection: resolvedSubjectReflection,
        }
      : null;

  // 선택이 바뀌면 queryKey 가 바뀌어 이전 오류와 결과가 함께 사라진다(한 번 실패한 뒤 다른 대학을 골라도 에러 화면이 남지 않는다).
  const cutsQuery = useQuery({
    queryKey: cutsKey(cutsTarget),
    queryFn: cutsTarget
      ? ({ signal }) => loadCuts(cutsTarget, signal)
      : skipToken,
    ...QUERY_OPTIONS,
  });
  // cuts 자체는 항상 데이터 또는 null이다. 조회 실패는 cutsError 로 갈라져 별도 불리언으로 빠진다.
  const cuts = cutsQuery.data ?? null;
  const cutsError = cutsQuery.isError;

  // G-1a: 제출 직전 호출 전용. 진행 중인 컷 조회가 있으면 끝날 때까지 기다린 뒤 그 순간의 확정 결과를
  // 돌려준다. 렌더 상태는 다음 렌더까지 반영이 늦어 낡은 값일 수 있어, 쿼리 캐시에서 직접 확정한다.
  // 이미 실패로 끝난 조회는 다시 부르지 않고 그 결과(cutsError true)를 그대로 돌려준다.
  const cutsTargetRef = useRef(cutsTarget);
  cutsTargetRef.current = cutsTarget;
  const awaitCuts = useCallback(async () => {
    const target = cutsTargetRef.current;
    if (!target) return { cuts: null, cutsError: false };
    const queryKey = cutsKey(target);
    const state = queryClient.getQueryState(queryKey);
    if (state?.status === "error" && state.fetchStatus === "idle") {
      return { cuts: null, cutsError: true };
    }
    try {
      const settled = await queryClient.fetchQuery({
        queryKey,
        queryFn: ({ signal }) => loadCuts(target, signal),
        staleTime: Infinity,
      });
      return { cuts: settled, cutsError: false };
    } catch {
      return { cuts: null, cutsError: true };
    }
  }, [queryClient]);

  const levels = useMemo(() => {
    const base = [
      {
        key: "university",
        label: "대학 선택",
        // 정본 마스터(2026-08-11 교체) university_key 표기가 '건국대학교'가 아니라 '건국대'다
        // (전 대학 접미사 '대학교' 없이 '대'로 통일), 실측값으로 플레이스홀더를 갱신했다.
        placeholder: "건국대",
        options: universities.data.map((u) => u.university_name),
        loading: universities.loading,
        error: universities.error,
        // 대학 단계에만 재시도를 준다, 하위 단계는 상위 선택을 바꾸면 자연히 재조회된다.
        onRetry: retryUniversities,
      },
      {
        key: "department",
        label: "학과 또는 모집단위",
        placeholder: "경영학과",
        options: departments.data.map((d) => d.department_name),
        loading: departments.loading,
        error: departments.error,
      },
      {
        key: "admissionType",
        label: "전형 유형",
        // main_track 값도 '학생부종합'이 아니라 '종합'(축약형), 하드코딩하지 않고 조회 결과를
        // 그대로 쓰지만, 플레이스홀더는 예시 텍스트라 실측값으로 맞춘다.
        placeholder: "종합",
        options: mainTrackOptions,
        loading: trackRows.loading,
        error: trackRows.error,
      },
      {
        key: "detailType",
        label: "세부 전형명",
        placeholder: "일반전형",
        options: admissionTrackOptions,
        loading: trackRows.loading,
        error: trackRows.error,
      },
    ];

    if (showSubjectReflectionLevel) {
      base.push({
        key: "subjectReflection",
        label: "반영교과/영역",
        placeholder: "국어/영어/수학",
        options: subjectReflectionCandidates,
        loading: trackRows.loading,
        error: trackRows.error,
      });
    }

    return base;
  }, [
    universities,
    departments,
    mainTrackOptions,
    admissionTrackOptions,
    subjectReflectionCandidates,
    showSubjectReflectionLevel,
    trackRows.loading,
    trackRows.error,
    retryUniversities,
  ]);

  return {
    levels,
    cuts,
    cutsError,
    admissionMeta: cuts ? { year: cuts.year } : null,
    awaitCuts,
  };
}
