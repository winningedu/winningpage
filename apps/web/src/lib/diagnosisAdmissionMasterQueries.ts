/**
 * 학습진단 스텝5(q15) 캐스케이드 — 대학·학과·전형 축 조회.
 *
 * `src/lib/admissionResultsQueries.js`(입결정보 `/admission/results` 페이지 전용, 다른 세션이
 * 소유·수정 중)를 재사용하지 않는다 — 그 파일의 Q1/Q2/Q3 는 전부 `.eq('recruitment_period', ...)`
 * 필터를 건다. dev `admission_results` 가 2026-08-11 정본 43,170행(`입결_마스터_2개년.xlsx`)으로
 * 교체되면서 그 컬럼 자체가 사라졌다(실측: `42703 column admission_results.recruitment_period
 * does not exist`). 그 파일은 다른 세션이 새 스키마에 맞춰 고칠 예정이라 우리가 손대지 않는다 —
 * 이 파일이 학습진단 전용으로 같은 인덱스 뷰·테이블을 recruitment_period 없이 직접 조회한다.
 *
 * select('*') 금지 — 대입모집요강 5MB+/57014 timeout 전례(admissionResultsQueries.js 헤더 주석과
 * 동일 규율). 필요한 컬럼만 명시한다.
 */

import {
  type admissionDepartment,
  admissionDepartmentsResponse,
} from "@winning/shared/diagnosis/admission-departments.js";
import {
  type admissionTrackRow,
  admissionTracksResponse,
} from "@winning/shared/diagnosis/admission-tracks.js";
import {
  admissionUniversitiesResponse,
  type admissionUniversity,
} from "@winning/shared/diagnosis/admission-universities.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

type AdmissionUniversity = z.output<typeof admissionUniversity>;
type AdmissionDepartment = z.output<typeof admissionDepartment>;
type AdmissionTrackRow = z.output<typeof admissionTrackRow>;

interface QueryResult<T> {
  data: T[];
  error: unknown;
}

// admission_result_university_index/admission_result_department_index는 집계
// 뷰라 group by 대상 컬럼도 nullable로 낸다(packages/shared/diagnosis 의 계약이 같은 모양이다).

function fail<T>(label: string, error: unknown): QueryResult<T> {
  console.error(`${label} 조회 실패:`, error);
  return { data: [], error };
}

function ok<T>(data: T[] | null | undefined): QueryResult<T> {
  return { data: data ?? [], error: null };
}

/**
 * 요청 실패(서버 오류, 오프라인, 중단)는 api 가 예외로 던진다. 던지면 async 함수가 reject 되고, 호출부
 * (useAdmissionCascade)의 `.then` 이 실행되지 않아 loading 이 영구히 true 로 고착된다(에러 화면, 재시도
 * 진입 자체가 막힘). 그래서 어떤 실패든 항상 { data:[], error } 로 돌려준다.
 */
async function run<T>(
  label: string,
  build: () => Promise<T[]>,
): Promise<QueryResult<T>> {
  try {
    return ok<T>(await build());
  } catch (error) {
    return fail<T>(label, error);
  }
}

/** 대학 목록, 문항 진입 시 1회(admission_result_university_index). */
export async function fetchAdmissionUniversities(signal?: AbortSignal) {
  return run<AdmissionUniversity>("대학 목록", async () => {
    const { items } = await api
      .get("diagnosis/admission-universities", { signal })
      .json(admissionUniversitiesResponse);
    return items;
  });
}

/** 학과 목록, 대학 선택 시(admission_result_department_index). */
export async function fetchAdmissionDepartments(
  universityKey?: string | null,
  signal?: AbortSignal,
) {
  if (!universityKey) return ok<AdmissionDepartment>([]);

  return run<AdmissionDepartment>("학과 목록", async () => {
    const { items } = await api
      .get("diagnosis/admission-departments", {
        signal,
        searchParams: { universityKey },
      })
      .json(admissionDepartmentsResponse);
    return items;
  });
}

/**
 * 전형 유형(main_track)/세부 전형명(admission_track)/반영교과(subject_reflection) 파생용
 * 원본 행. 학과 선택 시 1회, 이후 3단계 옵션을 전부 이 결과에서 클라이언트 파생시켜
 * (diagnosisAdmissionCascade.js) 추가 라운드트립을 늘리지 않는다.
 */
export async function fetchAdmissionTrackRows(
  universityKey?: string | null,
  departmentKey?: string | null,
  signal?: AbortSignal,
) {
  if (!universityKey || !departmentKey) return ok<AdmissionTrackRow>([]);

  return run<AdmissionTrackRow>("입결 상세", async () => {
    const { items } = await api
      .get("diagnosis/admission-tracks", {
        signal,
        searchParams: { universityKey, departmentKey },
      })
      .json(admissionTracksResponse);
    return items;
  });
}
