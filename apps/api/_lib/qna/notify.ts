// 온라인문의 답변 알림톡. 수신자는 작성자 본인 번호(profiles.phone), 답변 일시는 작성자 시간대(profiles.time_zone)로 쓴다.
// 시간대나 번호가 없으면 보내지 않고 사유만 돌려준다(기본 시간대로 채우지 않는다). 답변은 이미 저장됐으므로 어떤 경우에도
// 던지지 않는다. 로그에는 문의 id 와 사유만 적고 이름, 번호, 제목은 적지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidTimeZone } from "@winning/core/time/zone.js";
import type { QnaAnswerNotice } from "@winning/shared/qna/admin.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import { formatNoticeTime } from "#api/_lib/messaging/noticeTime.js";

interface QnaAnsweredInput {
  postId: string;
  authorId: string | null;
  title: string;
  answeredAt: string;
}

interface NoticeProfile {
  name: string | null;
  phone: string | null;
  time_zone: string | null;
}

export async function notifyQnaAnswered(
  db: SupabaseClient,
  input: QnaAnsweredInput,
): Promise<QnaAnswerNotice> {
  const label = `[qna] qnaAnswered post=${input.postId}`;
  try {
    if (!input.authorId) {
      console.warn(`${label} skipped reason=no_profile`);
      return "no_profile";
    }
    const { data, error } = await db
      .from("profiles")
      .select("name, phone, time_zone")
      .eq("id", input.authorId)
      .maybeSingle();
    const profile = data as NoticeProfile | null;
    if (error || !profile?.name) {
      console.warn(`${label} skipped reason=no_profile`);
      return "no_profile";
    }
    if (!isValidTimeZone(profile.time_zone)) {
      console.warn(`${label} skipped reason=no_time_zone`);
      return "no_time_zone";
    }
    if (!profile.phone) {
      console.warn(`${label} skipped reason=no_phone`);
      return "no_phone";
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "qnaAnswered",
      phone: profile.phone,
      profileId: input.authorId,
      variables: {
        고객명: profile.name,
        문의제목: input.title,
        답변일시: formatNoticeTime(
          new Date(input.answeredAt),
          profile.time_zone,
        ),
      },
      dedupeKey: `qnaAnswered:${input.postId}`,
    });
    if (outcome.status === "sent") return "sent";
    if (outcome.status === "skipped" && outcome.reason === "no_phone") {
      console.warn(`${label} skipped reason=no_phone`);
      return "no_phone";
    }
    console.error(`${label} not sent`);
    return "failed";
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
    return "failed";
  }
}
