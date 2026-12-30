// 학생 본인 공용 프로필(/api/student-profile) 브라우저 호출. 성장설계, 심화탐구, 자기평가가 함께 쓴다.
// 대상은 언제나 로그인한 본인이다(서버가 토큰으로 정한다). 계약은 packages/shared/student-profile/contract.ts.
// 쓰기는 화면의 기존 제출 흐름 안에서 한 단계로 불린다. 실패해도 던지지 않고 결과로 돌려준다(옛 동작과 같다).

import { queryOptions } from "@tanstack/react-query";
import {
  studentNameResponse,
  type studentProfileBody,
  type studentPromoteBody,
} from "@winning/shared/student-profile/contract.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { currentEntry } from "@/lib/premium-entry/state";

type StudentProfileInput = z.input<typeof studentProfileBody>;
type PromoteInput = z.input<typeof studentPromoteBody>;
type WriteResult = { ok: true } | { ok: false };
type PromoteResult =
  | { ok: true }
  | { ok: false; reason: "db_error" | "no_row" };

/** profiles 본인 행의 이름. 없거나 비면 null. */
export async function fetchStudentName(
  signal?: AbortSignal,
): Promise<string | null> {
  // 진입 중의 이름은 시작 응답의 것이다. 이 라우트는 컨설턴트 본인을 답한다.
  const entry = currentEntry();
  if (entry) return entry.studentName;
  const body = await api
    .get("student-profile/name", { signal })
    .json(studentNameResponse);
  return body.name;
}

/** 셸 사이드바 이름. 실패하면 data 가 비어 이름 줄만 빠지고 화면은 계속 뜬다. */
export function studentNameQuery(userId: string | null) {
  return queryOptions({
    queryKey: ["student-profile", "name", userId] as const,
    queryFn: ({ signal }) => fetchStudentName(signal),
    staleTime: 5 * 60_000,
    enabled: !!userId,
    retry: 0,
  });
}

/** 본인 student_profiles 행 upsert. 보낸 칸만 쓴다. */
export async function saveStudentProfile(
  body: StudentProfileInput,
): Promise<WriteResult> {
  // 진입 중에는 공용 프로필을 저장하지 않는다. 서비스 세션에는 요청 본문의 값이 그대로 들어간다.
  if (currentEntry()) return { ok: true };
  try {
    await api.put("student-profile", { json: body });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** 새 학년도 승급. 학년과 학기만 바꾼다. 본인 행이 없으면 no_row 다. */
export async function promoteGrade(next: PromoteInput): Promise<PromoteResult> {
  try {
    await api.post("student-profile/promote", { json: next });
    return { ok: true };
  } catch (error) {
    const noRow = error instanceof ApiError && error.status === 404;
    return { ok: false, reason: noRow ? "no_row" : "db_error" };
  }
}
