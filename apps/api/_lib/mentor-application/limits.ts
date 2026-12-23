// 멘토 지원서 제출 한도. 번호와 IP 기준으로 직전 제출, 일일, 시간당 횟수를 센다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { MENTOR_APPLY_ERROR } from "@winning/shared/apply/mentor-apply.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { PHONE_PURPOSE } from "#api/_lib/mentor-application/verification.js";

// 제출 한도. apps/api/_lib/phoneCode.js 의 checkSendLimits 상수 패턴을 그대로 따른다.
// 발송과 달리 외부 요금이 나가지 않으므로 전역 상한은 두지 않았고, 대신 번호, IP
// 기준만 건다. 지원서는 한 사람이 여러 번 낼 이유가 없어 수치가 훨씬 빡빡하다.
const SUBMIT_COOLDOWN_SECONDS = 60;
const MAX_SUBMITS_PER_PHONE_DAY = 3;
const MAX_SUBMITS_PER_IP_HOUR = 5;
const MAX_SUBMITS_PER_IP_DAY = 10;

const limited = (code: string, retryAfter: number) =>
  new ProblemError(429, "잠시 후 다시 시도해 주세요.", code, {
    retry_after: retryAfter,
  });

function isoAgo(seconds: number): string {
  return new Date(Date.now() - seconds * 1000).toISOString();
}

async function countSubmitsSince(
  supabase: SupabaseClient,
  column: string,
  value: string,
  seconds: number,
): Promise<number> {
  const { count, error } = await supabase
    .from("mentor_applications")
    .select("id", { count: "exact", head: true })
    .eq(column, value)
    .gte("created_at", isoAgo(seconds));

  if (error) throw error;
  return count || 0;
}

/**
 * mentor_applications 는 insert 가 **성공**한 건만 담는다, 필드 검증 실패, 업로드
 * 실패로 끝난 시도는 countSubmitsSince 어디에도 잡히지 않는다. 반면
 * consumePhoneVerification 은 성공이든 실패든 시도 시작 시점에 무조건 phone_verifications
 * 행을 소비한다(그 함수 주석 참고). 그래서 이 목적(purpose)으로 "소비된" 행 수가
 * 실패 포함 실제 시도 수에 더 가깝다, 새 테이블 없이 기존 자산(phone_verifications)
 * 으로 실패 요청까지 세는 근사치다. 완벽히 하려면 전용 시도 로그 테이블이 필요하다
 * (리포트 참고).
 */
async function countAttemptsSince(
  supabase: SupabaseClient,
  column: string,
  value: string,
  seconds: number,
): Promise<number> {
  const { count, error } = await supabase
    .from("phone_verifications")
    .select("id", { count: "exact", head: true })
    .eq("purpose", PHONE_PURPOSE)
    .not("consumed_at", "is", null)
    .eq(column, value)
    .gte("consumed_at", isoAgo(seconds));

  if (error) throw error;
  return count || 0;
}

export async function assertSubmitAllowed(
  supabase: SupabaseClient,
  { phone, ip }: { phone: string; ip: string },
): Promise<void> {
  // 읽기는 번호와 IP 만 필요하다. 모두 함께 시작하고 결과는 원래 순서(직전 제출, 번호 일일, IP 시간당, IP 일일)대로 본다.
  const latestRead = startEarly(
    supabase
      .from("mentor_applications")
      .select("created_at")
      .eq("phone", phone)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const phoneSubmitsRead = startEarly(
    countSubmitsSince(supabase, "phone", phone, 86400),
  );
  const phoneAttemptsRead = startEarly(
    countAttemptsSince(supabase, "phone", phone, 86400),
  );
  const ipHourlySubmitsRead = startEarly(
    countSubmitsSince(supabase, "request_ip", ip, 3600),
  );
  const ipHourlyAttemptsRead = startEarly(
    countAttemptsSince(supabase, "request_ip", ip, 3600),
  );
  const ipDailySubmitsRead = startEarly(
    countSubmitsSince(supabase, "request_ip", ip, 86400),
  );
  const ipDailyAttemptsRead = startEarly(
    countAttemptsSince(supabase, "request_ip", ip, 86400),
  );

  // 1) 같은 번호의 직전 제출. 더블클릭, 재시도로 같은 지원서가 두 벌 쌓이는 걸 막는다.
  const { data: latest, error: latestError } = await latestRead;

  if (latestError) throw latestError;

  if (latest) {
    const elapsed = (Date.now() - new Date(latest.created_at).getTime()) / 1000;

    if (elapsed < SUBMIT_COOLDOWN_SECONDS) {
      throw limited(
        MENTOR_APPLY_ERROR.SUBMIT_COOLDOWN,
        Math.ceil(SUBMIT_COOLDOWN_SECONDS - elapsed),
      );
    }
  }

  // 2) 번호 기준 일일. insert 성공 카운트와 소비된 인증(=시도) 카운트 중 큰 쪽을 쓴다.
  // 실패로 끝난 시도도 재시도를 막아야 하기 때문이다.
  const phoneDailyCount = Math.max(
    await phoneSubmitsRead,
    await phoneAttemptsRead,
  );

  if (phoneDailyCount >= MAX_SUBMITS_PER_PHONE_DAY) {
    throw limited(MENTOR_APPLY_ERROR.PHONE_DAILY_LIMIT, 86400);
  }

  // 3) IP 기준. 번호를 바꿔가며 도배하는 경우. 마찬가지로 두 카운트 중 큰 쪽.
  const ipHourlyCount = Math.max(
    await ipHourlySubmitsRead,
    await ipHourlyAttemptsRead,
  );

  if (ipHourlyCount >= MAX_SUBMITS_PER_IP_HOUR) {
    throw limited(MENTOR_APPLY_ERROR.IP_HOURLY_LIMIT, 3600);
  }

  const ipDailyCount = Math.max(
    await ipDailySubmitsRead,
    await ipDailyAttemptsRead,
  );

  if (ipDailyCount >= MAX_SUBMITS_PER_IP_DAY) {
    throw limited(MENTOR_APPLY_ERROR.IP_DAILY_LIMIT, 86400);
  }
}
