// TanStack Query 도입 — docs/client-auth-query-plan.md B-2.
//
// 목표관리(/app/goal/*) 진입 경로에서 같은 데이터(entitlement, goal/student)를
// 미들웨어(routeMiddleware.ts)와 화면 컴포넌트(Dashboard.tsx, RequireEntitlement.tsx,
// SessionContext.tsx)가 각자 다시 조회하던 것을 캐시 하나로 묶는다. 미들웨어는
// React 트리 밖(라우터 데이터 로딩 단계)에서 실행되므로 useQuery 훅을 쓸 수 없다 —
// 그래서 QueryClient를 컴포넌트가 아니라 모듈 top-level에 싱글턴으로 둔다
// (routeMiddlewareCache.ts의 모듈 레벨 Map과 동일한 이유).
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { ymdIn } from "@winning/core/time/day.js";
import {
  SESSION_CHECK_CODE,
  sessionCheckResponse,
} from "@winning/shared/account/session-check.js";
import { bootstrapResponse } from "@winning/shared/performance/bootstrap.js";
import type { z } from "zod";
import { fetchEntitlement } from "@/lib/entitlement";
import {
  fetchGoalPlanTasks,
  fetchGoalReport,
  fetchGoalStudent,
  fetchGoalTimer,
  fetchGoalWorkbooks,
  fetchTodayGoalRecord,
} from "@/lib/goalApi";
import { ApiError, api, hasSession } from "@/lib/http/client";
import { performanceRequest } from "@/lib/performance/apiClient";
import { fetchSubmissionForm } from "@/lib/performance/submission";
import {
  clearEntry,
  currentEntry,
  leaveDocument,
} from "@/lib/premium-entry/state";
import { supabase } from "@/lib/supabase";

type PerformanceBootstrapPayload = z.output<typeof bootstrapResponse>;

// receivedAtMs 는 타이머 응답을 받은 순간의 내 시각이라, 서버 시각과의 차이를 화면이 렌더 중에
// Date.now() 없이 구하게 해 준다.
interface GoalTimerSnapshot {
  summary: Extract<
    Awaited<ReturnType<typeof fetchGoalTimer>>,
    { kind: "success" }
  >["summary"];
  receivedAtMs: number;
}

// 킥(다른 기기 로그인으로 인한 강제 세션 종료) 감지, 탭 focus 시
// api/session-check를 물어본다(전역 기본값 refetchOnWindowFocus:true, 위
// QueryClient 참고). 폴링, Realtime은 쓰지 않는다, focus 시점에만 확인해도
// "킥당한 채로 화면을 계속 보고 있다가 조작하는" 사고를 막기엔 충분하고, 그
// 이상은 이 라우트를 부르는 비용(매 세션마다 auth.getUser 호출)을 정당화하지
// 못한다.
//
// 반환값은 예외가 아니라 3값 문자열이다(entitlement/goalStudent와 달리
// "판정 불가"를 error로 승격하지 않는다), 오탐 방지가 최우선이라, 네트워크
// 실패, 서버 오류까지도 전부 "unknown"(조용히 무시)으로 뭉개고 "kicked" 단
// 하나만 소비처(SessionKickGuard)가 반응해야 하는 신호로 남긴다.
//   ok, 세션 유효.
//   kicked, 서버가 이 세션을 명시적으로 폐기함(apps/api/_routes/account/session-check.ts의
//             SESSION_REVOKED). 이것만 킥 확정.
//   unknown, 그 외 전부(토큰 없음, 일반 401, 네트워크 오류, 타임아웃 등).
export type SessionCheckResult = "ok" | "kicked" | "unknown";

// 4xx 는 다시 해도 같은 결과라 재시도하지 않는다. 그 밖의 에러는 한 번만 재시도한다.
function retryOnce(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status !== null && error.status < 500)
    return false;
  return failureCount < 1;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: retryOnce,
      refetchOnWindowFocus: true,
    },
    mutations: { retry: 0 },
  },
});

/** entitlement queryFn이 판정 불가(allowed===null) 상태를 캐싱하지 않도록 던지는
 * 전용 에러 — 리뷰 CRITICAL/H2 대응. 성공 데이터로 캐싱되면 서버 장애 중인
 * 결제 사용자가 최대 staleTime만큼 "판정 불가"를 그대로 재사용받을 위험이 있다. */
class EntitlementCheckFailedError extends Error {
  constructor() {
    super("entitlement-check-failed");
    this.name = "EntitlementCheckFailedError";
  }
}

/** goalStudent queryFn이 kind:'error'(판정 불가) 상태를 캐싱하지 않도록 던지는
 * 전용 에러 — EntitlementCheckFailedError와 동일한 이유. kind:'no-session'/
 * 'not-allowed'는 정상 판정이라 여기 해당하지 않는다(그대로 캐싱). */
class GoalStudentCheckFailedError extends Error {
  constructor() {
    super("goal-student-check-failed");
    this.name = "GoalStudentCheckFailedError";
  }
}

// 이용권 판정 — staleTime 15초. 예전엔 5분이었으나, dev의 routeMiddlewareCache TTL과
// 맞추기 위해 15초로 낮췄다(리뷰 H3) — 5분이면 학부모 대리결제·어드민 수동 부여
// 시점부터 최대 5분간 화면이 옛 판정을 들고 있을 수 있어 dev 대비 회귀였다.
// 결제 완료(usePaymentConfirmation) 시점에는 invalidateQueries(['entitlement'])로
// 이 staleTime을 우회해 즉시 재조회하게 한다(본인 탭 즉시 반영, 그 외 시나리오는
// 15초 창을 그대로 둔다 — dev와 동등 수준).
const ENTITLEMENT_STALE_MS = 15_000;

// queryKey에 userId를 반드시 포함한다(리뷰 CRITICAL C1) — 계정 A로 조회해 캐싱된
// entitlement가, 로그아웃 없이 계정 B로 전환된 세션에서도 같은 키('entitlement',
// serviceKey)로 재사용되면 B가 A의 이용권 판정을 그대로 받는 캐시 오염이 발생한다.
//
// enabled: !!userId를 팩토리 자체에 둔다(재검증 MEDIUM) — 이전엔 SessionContext
// 하나만 개별로 enabled를 얹었는데, 그 방식은 다음 소비처가 똑같이 얹는 것을
// 잊으면 게스트 상태에서도 useQuery가 관찰자를 만들어 조회를 시도하는 사고가
// 재발할 수 있다. 팩토리에 두면 모든 useQuery 소비처가 자동 상속한다.
// ⚠️ ensureQueryData(routeMiddleware.ts, RequireEntitlement의 standalone 경로)는
// enabled를 무시하고 항상 조회한다 — 두 호출부 모두 그 전에 이미 세션/userId
// 존재를 직접 확인한 뒤에만 이 함수를 부르므로 영향이 없다.
export function entitlementQueryOptions(
  serviceKey: string,
  userId: string | null,
) {
  return queryOptions({
    queryKey: ["entitlement", userId, serviceKey] as const,
    queryFn: async () => {
      const result = await fetchEntitlement(serviceKey);
      // allowed===null(판정 불가)은 성공 데이터로 캐싱하지 않는다 — throw해서
      // TanStack Query가 error 상태로 다루게 한다. 호출부는 ensureQueryData/
      // useQuery의 실패를 각자의 check-failed 분기로 매핑한다.
      if (result.allowed === null) {
        throw new EntitlementCheckFailedError();
      }
      return result;
    },
    staleTime: ENTITLEMENT_STALE_MS,
    enabled: !!userId,
    // 판정 불가는 재시도로 회복시키지 않는다(재검증 MEDIUM) — 전역 기본값(retry:1)을
    // 여기서 0으로 덮어 즉시 error(check-failed)로 떨어지게 한다. 자동 재시도가
    // 아니라 "다시 시도" 버튼(RequireEntitlement.retry/GoalAccessBoundary.retry)이
    // invalidateQueries로 다시 조회하는 것이 회복 경로다 — retry:1이던 시절엔
    // 15초 타임아웃 실패가 재시도 1회를 더 거쳐 최대 31초까지 사용자를 기다리게
    // 했는데, 이제 15초로 줄어든다.
    retry: 0,
  });
}

// GET /api/goal/student — 라우트 진입 시 미들웨어(requireGoalOnboardingDoneMiddleware,
// goalOnboarding.ts의 isOnboardingDone 경유)와 Dashboard.tsx가 같은 응답을 공유한다.
// staleTime은 routeMiddlewareCache.ts가 쓰던 TTL(15초)과 같은 값을 그대로 가져왔다 —
// "미들웨어 판정 직후 컴포넌트가 마운트되는 그 찰나"만 재조회를 막으면 되는
// 목적이 같기 때문이다(§7 효과 확인: goal 진입 시 1회로 수렴).
//
// ⚠️ fetchGoalStudent는 예외를 던지지 않고 실패도 discriminated union(kind)으로
// 돌려주는 이 저장소의 관례를 따른다(goalApi.ts 헤더 주석) — 다만 kind:'error'만은
// entitlement의 allowed===null과 동일한 "판정 불가"라 예외로 승격해 던진다(리뷰 H2).
// kind:'no-session'/'not-allowed'는 서버가 내린 정상 판정이므로 그대로 성공 데이터로
// 캐싱한다. "다시 시도" 버튼(GoalAccessBoundary)은 invalidateQueries로 staleTime을
// 우회해 강제로 새로 조회한다(각 호출부 주석 참고).
const GOAL_STUDENT_STALE_MS = 15_000;

// entitlement와 동일한 이유로 queryKey에 userId를 포함한다(리뷰 CRITICAL C1).
// enabled: !!userId·retry: 0도 entitlementQueryOptions와 동일한 이유(재검증
// MEDIUM 둘 다) — 위 주석 참고. ensureQueryData(routeMiddleware.ts의
// requireGoalOnboardingDoneMiddleware 경유, goalOnboarding.isOnboardingDone)도
// enabled를 무시하지만 호출부가 이미 userId 존재를 확인한 뒤에만 부른다.
export function goalStudentQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "student", userId] as const,
    queryFn: async () => {
      const result = await fetchGoalStudent();
      if (result.kind === "error") {
        throw new GoalStudentCheckFailedError();
      }
      return result;
    },
    staleTime: GOAL_STUDENT_STALE_MS,
    enabled: !!userId,
    retry: 0,
  });
}

// GET /api/goal/daily-record — QA3 후속(사이드바 "오늘의 공부 기록" 미기록
// 뱃지 실배선). Dashboard.tsx("오늘의 목표" 카드)·DailyRecord.tsx(#26 페이지
// 프리필)·GoalSidebar.tsx(뱃지)가 같은 응답을 공유한다 — goalStudentQueryOptions와
// 동일한 이유로 캐시 하나를 셋이 나눠 쓴다(각자 별도 조회로 요청 3배가 되던 것을
// 막는다). fetchTodayGoalRecord는 실패도 discriminated union(kind)으로 돌려주는
// 관례를 따르므로(goalApi.ts 헤더 주석) goalStudentQueryOptions처럼 예외로
// 승격하지 않는다 — kind:'error'도 그대로 성공 데이터로 캐싱해 각 소비처가 자기
// 화면 안에서 기존 kind 분기를 그대로 쓴다(이 함수 도입 전 각자의 로컬
// useState+useEffect가 하던 분기와 동일).
const GOAL_DAILY_RECORD_STALE_MS = 15_000;

export function goalDailyRecordQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "daily-record", userId] as const,
    queryFn: () => fetchTodayGoalRecord(),
    staleTime: GOAL_DAILY_RECORD_STALE_MS,
    enabled: !!userId,
  });
}

// 나의 노력(Efforts.tsx)과 리포트 화면(GrowthReport/DirectionReport)의 조회는 예전에
// 화면에 들어올 때마다 새로 fetch하고 창 초점이나 재마운트로는 다시 부르지 않았다. 그 동작을
// 그대로 두려고 staleTime을 무한으로, gcTime을 0으로 둔다: 쓰기 뒤 갱신은 호출부의
// invalidateQueries가 맡고(활성 쿼리는 staleTime과 무관하게 다시 조회된다), 화면을 떠나면
// 캐시가 사라져 다시 들어올 때 빈 상태에서 새로 조회한다. 실패(kind !== 'success')는
// 던져서 error 상태로 두면 이전 data가 그대로 남아 "실패해도 화면을 비우지 않는다"가 된다.
// 재시도는 하지 않는다(예전에도 없었다).
const FRESH_PER_VISIT = {
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: 0,
  retry: 0,
} as const;

// GET /api/goal/workbooks, Efforts.tsx 문제집 목록.
export function goalWorkbooksQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "workbooks", userId] as const,
    queryFn: async () => {
      const outcome = await fetchGoalWorkbooks();
      if (outcome.kind !== "success") {
        console.error("[Efforts] 문제집 목록 조회 실패:", outcome);
        throw new Error("goal-workbooks-load-failed");
      }
      return outcome.workbooks;
    },
    enabled: !!userId,
    ...FRESH_PER_VISIT,
  });
}

// GET /api/goal/timer 의 visibleSubjects. 열공 타이머와 같은 소스(QA 행361)다. 응답이
// 비었거나 실패면 던져서, 호출부가 가진 기본 과목 목록을 그대로 쓰게 한다.
export function goalTimerSubjectsQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "timer-subjects", userId] as const,
    queryFn: async () => {
      const result = await fetchGoalTimer();
      const subjects =
        result.kind === "success" ? result.summary?.visibleSubjects : undefined;
      if (!subjects?.length) throw new Error("goal-timer-subjects-empty");
      return subjects;
    },
    enabled: !!userId,
    ...FRESH_PER_VISIT,
  });
}

// GET /api/goal/timer 열공 타이머 요약(Timer.tsx). 실패(kind 가 error 등)는 던져서 이전 data 를
// 남긴 채 error 상태로 두고, 세션 없음과 권한 없음은 예전처럼 화면을 바꾸지 않으려고 이전
// data 를 그대로 돌려준다.
export function goalTimerQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "timer", userId] as const,
    queryFn: async ({
      client,
      queryKey,
    }): Promise<GoalTimerSnapshot | null> => {
      const result = await fetchGoalTimer();
      if (result.kind === "success") {
        return { summary: result.summary, receivedAtMs: Date.now() };
      }
      if (result.kind === "no-session" || result.kind === "not-allowed") {
        return client.getQueryData<GoalTimerSnapshot>(queryKey) ?? null;
      }
      throw new Error("goal-timer-load-failed");
    },
    enabled: !!userId,
    ...FRESH_PER_VISIT,
  });
}

// GET /api/goal/plan-tasks 주간 학습 계획표(WeeklyPlan.tsx). from, to 는 학생 시간대로 자른 그 주의
// 첫날과 끝날이다. 결과는 kind 로 나뉜 응답 그대로 캐싱한다(화면이 kind 를 해석한다). 과제를
// 만들거나 지운 뒤에는 호출부가 ['goal','plan-tasks'] 를 무효화해 같은 주를 다시 조회한다.
export function goalWeekTasksQueryOptions(from: string, to: string) {
  return queryOptions({
    queryKey: ["goal", "plan-tasks", from, to] as const,
    queryFn: () => fetchGoalPlanTasks({ from, to }),
    ...FRESH_PER_VISIT,
  });
}

// GET /api/goal/report 성장 리포트(GrowthReport.tsx). period는 탭(weekly/monthly), at은
// 그 탭 안의 주/달 키다. 결과는 kind 로 나뉜 응답 그대로 캐싱한다(화면이 kind 를 해석한다).
// 인자 없이 호출하던 모양을 그대로 두려고 at 이 없으면 한 인자로만 부른다.
export function goalGrowthReportQueryOptions(
  period: "weekly" | "monthly",
  at: string | undefined,
) {
  return queryOptions({
    queryKey: ["goal", "report", period, at] as const,
    queryFn: () => fetchGoalReport(period, at),
    ...FRESH_PER_VISIT,
  });
}

// GET /api/goal/report 학습방향 리포트(DirectionReport.tsx). reportId 가 없으면 서버가
// 가장 최근 리포트를 고른다.
export function goalDirectionReportQueryOptions(
  tab: "naesin" | "jeongsi",
  reportId: string | undefined,
) {
  return queryOptions({
    queryKey: ["goal", "report", "direction", tab, reportId] as const,
    queryFn: () => fetchGoalReport("direction", reportId, tab),
    ...FRESH_PER_VISIT,
  });
}

// 학생 시간대의 오늘 하루치 계획 과제(QA 행286-B). 학생 응답에 시간대가 없으면(미온보딩)
// 오늘을 계산하지 않고 조회도 하지 않는다.
export function goalConnectedTasksQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["goal", "connected-tasks", userId] as const,
    queryFn: async () => {
      const student = await queryClient
        .ensureQueryData(goalStudentQueryOptions(userId))
        .catch(() => null);
      if (student?.kind !== "onboarded") return [];
      const today = ymdIn(new Date(), student.student.timeZone);
      const result = await fetchGoalPlanTasks({ from: today, to: today });
      if (result.kind !== "success") {
        console.error("[Efforts] 오늘 연결된 계획 과제 조회 실패:", result);
        throw new Error("goal-connected-tasks-load-failed");
      }
      return result.tasks;
    },
    enabled: !!userId,
    ...FRESH_PER_VISIT,
  });
}

// queryKey에 userId를 포함하는 이유는 entitlement/goalStudent와 같다(계정 전환
// 시 이전 계정의 캐시된 판정이 새 계정에 새어나가지 않도록). staleTime:0 —
// 이 판정은 "지금 이 순간 유효한가"만 의미가 있고, 잠깐이라도 stale한 값을
// 재사용하면 이미 킥당한 상태를 다음 focus까지 놓칠 수 있다. retry:0 — 재시도로
// "kicked"가 회복되는 상황은 없고(진짜 킥이면 계속 401), 일시적 실패는 다음
// focus 때 다시 물어보면 된다.
export function sessionCheckQueryOptions(userId: string | null) {
  return queryOptions({
    queryKey: ["session-check", userId] as const,
    queryFn: async ({ signal }): Promise<SessionCheckResult> => {
      // 로컬에 세션 자체가 없으면 물어볼 대상이 없다. enabled:!!userId로 보통
      // 걸러지지만, userId와 hasSession() 사이에 짧은 경쟁(세션 만료 등)이
      // 있을 수 있어 한 번 더 방어한다.
      if (!(await hasSession())) return "unknown";

      try {
        await api.get("session-check", { signal }).json(sessionCheckResponse);
        return "ok";
      } catch (error) {
        // 서버가 이 세션을 명시적으로 폐기한 401 만 킥이다. 그 밖의 HTTP 응답은 조용히 unknown 이다.
        if (error instanceof ApiError && error.status !== null) {
          return error.status === 401 &&
            error.code === SESSION_CHECK_CODE.SESSION_REVOKED
            ? "kicked"
            : "unknown";
        }
        // 이 실패는 "unknown"으로 조용히 삼켜지고 킥 판정에 영향을 주지
        // 않는다(오탐 방지가 최우선). 그 무해함을 로그 레벨에도 반영해
        // error가 아니라 warn으로 남긴다.
        console.warn("[session-check] 호출 오류(무시):", error);
        return "unknown";
      }
    },
    enabled: !!userId,
    retry: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

// GET /api/performance/bootstrap — 수행평가 앱 셸(PerformanceAppLayout, 사이드바 프로필
// 슬롯)과 채팅 페이지(PerformanceChatPage, §5.4 진입 분기 판정)가 같은 응답을 공유한다.
// 셸은 profile.name/schoolType과 lastSession.gradeLabel만 쓰고, 채팅 페이지는
// lastSession·latestDraft까지 전부 쓴다 — goalStudentQueryOptions와 같은 이유로 캐시
// 하나를 나눠 쓴다(요청 2벌이 되는 것을 막는다).
//
// 채팅 페이지는 화면 진입마다 최신 판정이 필요해(재개 분기가 stale 데이터로 잘못
// 갈리면 안 된다) `fetchQuery({ ...옵션, staleTime: 0 })`로 이 staleTime을 우회해
// 부른다 — 셸은 그 결과로 채워진 캐시를 staleTime 그대로 구독만 한다.
const PERFORMANCE_BOOTSTRAP_STALE_MS = 15_000;

// entitlement/goalStudent와 동일한 이유로 queryKey에 userId를 포함한다(리뷰 CRITICAL
// C1). accessToken은 로그인 여부 가드(enabled)로만 쓴다. 토큰은 공용 클라이언트가 붙인다. 이 파일이
// supabase.auth.getSession()을 새로 부르지 않는다(호출부가 이미 세션을 구독 중이므로
// 중복 조회가 된다).
export function performanceBootstrapQueryOptions(
  userId: string | null,
  accessToken: string | null,
) {
  return queryOptions({
    queryKey: ["performance", "bootstrap", userId] as const,
    queryFn: async ({ signal }): Promise<PerformanceBootstrapPayload> => {
      const result = await performanceRequest(
        api
          .get("performance/bootstrap", {
            signal,
          })
          .json(bootstrapResponse),
      );
      if (!result.ok) {
        throw new Error("performance-bootstrap-check-failed");
      }
      return result.data;
    },
    staleTime: PERFORMANCE_BOOTSTRAP_STALE_MS,
    enabled: !!userId && !!accessToken,
    retry: 0,
  });
}

// GET /api/performance/submission, STEP5 제출폼 재료(스키마와 이어 쓸 초안).
// 설계 리포트가 준비된 세션에서 한 번만 조회하고, 실패하면 호출부의 "다시 불러오기"가
// refetch 한다. 화면을 떠나면 캐시를 버리고(gcTime 0), 창 초점으로는 다시 부르지 않는다.
// 실패는 서버가 준 에러 객체 그대로 던진다(호출부가 userMessage 를 읽는다).
export function performanceSubmissionFormQueryOptions(
  sessionId: string | null,
  ready: boolean,
) {
  return queryOptions({
    queryKey: ["performance", "submission-form", sessionId] as const,
    queryFn: async () => {
      if (!sessionId) throw new Error("performance-submission-no-session");
      try {
        return await fetchSubmissionForm({ sessionId });
      } catch (error) {
        const code =
          typeof error === "object" && error !== null && "code" in error
            ? error.code
            : undefined;
        // 서버는 원 예외를 응답에 싣지 않는다(§8.6 공통 규약), 콘솔에만 코드를 남긴다.
        console.error("[performance] 제출폼 조회 실패:", code, error);
        throw error;
      }
    },
    enabled: ready && !!sessionId,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: 0,
  });
}

// 로그아웃 시 이전 유저의 이용권·목표관리 데이터가 다음 유저 세션에 잔존하면
// 안 된다. 위에서 queryKey에 userId를 넣어 계정별로 캐시가 이미 분리되지만,
// 그것만으로는 끝나지 않는다 — SIGNED_OUT 시점에 전체를 비우는 것은 여전히
// 유효한 안전장치이고(같은 이유로 routeMiddlewareCache.ts도 그렇게 한다), 추가로
// SIGNED_IN에서도 "직전 로그인 유저와 다른 유저로 전환됐는지"를 확인해 다르면
// 한 번 더 비운다(리뷰 CRITICAL C1 추가 안전장치) — 키가 항상 정확히 갱신된
// 상태로만 소비된다는 가정이 어딘가 깨지더라도(예: 컴포넌트가 stale한 userId
// 클로저를 들고 있는 경쟁 상태) 계정 전환 시점에 한 번 더 청소해 오염을 막는다.
//
// ⚠️ 이 콜백 안에서는 supabase 비동기 API를 부르지 않는다(SessionContext.tsx의
// 동일 주석 참고 — supabase-js가 내부 락을 잡고 있어 교착할 수 있다). session
// 인자는 이벤트와 함께 동기로 전달되는 값이라 추가 조회가 필요 없다.
// queryClient.clear()는 동기 호출이다.
let lastSignedInUserId: string | null = null;

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    lastSignedInUserId = null;
    queryClient.clear();
    // 진입 중이던 탭은 문서를 새로 열어 학생의 화면과 저장을 남기지 않는다.
    if (currentEntry()) {
      clearEntry();
      leaveDocument("/");
    }
    return;
  }

  if (event === "SIGNED_IN") {
    const nextUserId = session?.user?.id ?? null;
    if (nextUserId && lastSignedInUserId && nextUserId !== lastSignedInUserId) {
      queryClient.clear();
    }
    lastSignedInUserId = nextUserId;
  }
});
