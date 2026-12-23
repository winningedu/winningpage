// 학습진단 리포트 영속화 클라이언트: 읽기 계약.
// QA 시트 행 210. 저장은 서버 채점 API(apps/api/_routes/diagnosis/submit.ts)가 맡는다.
//
// 읽기는 서버 라우트(GET /api/diagnosis/report, /api/diagnosis/reports)가 맡는다. 서버가 옛 RLS 정책
// (본인, 승인된 연결의 학부모, 관리자만 select)과 같은 행 범위를 지킨다. 그래서 여기 함수들은 권한 판정을
// 따로 하지 않는다. 권한 없는 attemptId/profileId 로 조회하면 단건은 404(없음과 같다), 목록은 빈 배열이다
// (에러가 아니다). 화면 쪽 "권한없음" 문구는 그 빈 결과를 보고 판단한다.

import { reportResponse } from "@winning/shared/diagnosis/report.js";
import {
  type reportListItem,
  reportsResponse,
} from "@winning/shared/diagnosis/reports.js";
import { studentNameResponse } from "@winning/shared/diagnosis/student-name.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

export type DiagnosisReportRow = z.output<typeof reportResponse>;
export type DiagnosisReportListItem = z.output<typeof reportListItem>;

/** attempt_id(PK)로 리포트 한 건을 읽는다. FreeDiagnosisReport/ChildDiagnosisReport의
 * `:attemptId` 라우트가 쓴다. 없음, 권한없음, 요청 실패는 모두 null 이다. */
export async function fetchDiagnosisReport(
  attemptId: string,
  signal?: AbortSignal,
): Promise<DiagnosisReportRow | null> {
  try {
    return await api
      .get("diagnosis/report", { searchParams: { attemptId }, signal })
      .json(reportResponse);
  } catch (error) {
    console.warn("[diagnosis-report] 단건 조회 실패:", error);
    return null;
  }
}

/** 프로필의 리포트 목록(최신순), payload 제외. ChildDiagnosisReports, MyDiagnosisReports 목록과 MyServicesTab 이 쓴다. */
export async function listDiagnosisReports(
  profileId: string,
  signal?: AbortSignal,
): Promise<DiagnosisReportListItem[]> {
  try {
    const { items } = await api
      .get("diagnosis/reports", { searchParams: { profileId }, signal })
      .json(reportsResponse);
    return items;
  } catch (error) {
    console.warn("[diagnosis-report] 목록 조회 실패:", error);
    return [];
  }
}

/** 로그인한 본인의 프로필 이름. 리포트 PDF 파일명용이라 없거나 실패하면 빈 문자열이다. */
export async function fetchDiagnosisStudentName(
  signal?: AbortSignal,
): Promise<string> {
  try {
    const { name } = await api
      .get("diagnosis/student-name", { signal })
      .json(studentNameResponse);
    return name ?? "";
  } catch (error) {
    console.warn("[diagnosis-report] 이름 조회 실패:", error);
    return "";
  }
}
