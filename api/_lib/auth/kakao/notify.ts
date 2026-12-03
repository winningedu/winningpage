// 카카오 연결, 해제 알림톡(결정 18, 19). 수신자는 회원 본인 번호(profiles.phone), 일시는 회원 시간대(profiles.time_zone)로 쓴다.
// 시간대나 번호가 없으면 보내지 않고 로그만 남긴다(기본 시간대로 채우지 않는다). 연결과 해제는 이미 저장됐으므로 발송 결과로
// 요청을 실패시키지 않는다(템플릿 승인 전에는 코드 환경변수가 없어 실패 로그만 남는다). 로그에는 회원 id 만 적는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidTimeZone } from "../../../../src/lib/time/zone.js";
import { sendAndLog } from "../../messaging/alimtalkSend.js";

interface NoticeProfile {
  name: string | null;
  phone: string | null;
  time_zone: string | null;
}

/** "2026년 12월 1일 오후 3:05". 시간대는 회원 것을 받는다. */
export function formatNoticeTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone,
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);
}

export async function notifyKakaoLink(
  db: SupabaseClient,
  userId: string,
  templateKey: "kakaoLinked" | "kakaoUnlinked",
  at: Date,
): Promise<void> {
  const label = `[auth/kakao] ${templateKey} user=${userId}`;
  try {
    const { data, error } = await db
      .from("profiles")
      .select("name, phone, time_zone")
      .eq("id", userId)
      .maybeSingle();
    const profile = data as NoticeProfile | null;
    if (error || !profile) {
      console.error(`${label} skipped reason=no_profile`);
      return;
    }
    if (!isValidTimeZone(profile.time_zone)) {
      console.warn(`${label} skipped reason=no_time_zone`);
      return;
    }
    if (!profile.phone) {
      console.warn(`${label} skipped reason=no_phone`);
      return;
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey,
      phone: profile.phone,
      profileId: userId,
      variables: {
        고객명: profile.name ?? "",
        일시: formatNoticeTime(at, profile.time_zone),
      },
      dedupeKey: `${templateKey}:${userId}:${at.toISOString()}`,
    });
    if (outcome.status === "failed") console.error(`${label} failed`);
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}
