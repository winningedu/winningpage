// 새 문의 접수 담당자 알림톡(결정 25). 수신자는 담당자 번호(CONSULT_STAFF_PHONE), 접수 일시는 담당자 시간대
// (CONSULT_STAFF_TIME_ZONE)로 쓴다. 둘 중 하나라도 없거나 시간대가 올바르지 않으면 기본값으로 채우지 않고 보내지 않는다.
// 문의는 이미 저장됐으므로 어떤 경우에도 던지지 않는다. 로그에는 테이블과 id, 사유만 적고 번호와 이름은 적지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidTimeZone } from "../../../src/lib/time/zone.js";
import { sendAndLog } from "../messaging/alimtalkSend.js";
import { formatNoticeTime } from "../messaging/noticeTime.js";
import { isQaAccount } from "../qaAccount.js";
import { isSchoolmentorSite } from "../site.js";

interface ConsultReceivedInput {
  route: "qnaIntro" | "consultRequest";
  table: "qna_posts" | "premium_consult_requests";
  rowId: string;
  applicantName: string;
  receivedAt: string;
  authorId: string | null;
}

function routeLabel(route: ConsultReceivedInput["route"]): string {
  if (route === "qnaIntro") return "온라인문의 도입 문의";
  return isSchoolmentorSite() ? "이용안내 도입 문의" : "프리미엄 상담 신청";
}

export async function notifyConsultReceived(
  db: SupabaseClient,
  input: ConsultReceivedInput,
): Promise<void> {
  const label = `[consult] consultReceived table=${input.table} id=${input.rowId}`;
  try {
    const phone = process.env.CONSULT_STAFF_PHONE;
    if (!phone) {
      console.warn(`${label} skipped reason=no_staff_phone`);
      return;
    }
    const zone = process.env.CONSULT_STAFF_TIME_ZONE;
    if (!isValidTimeZone(zone)) {
      console.warn(`${label} skipped reason=no_staff_time_zone`);
      return;
    }
    if (input.authorId && (await isQaAccount(db, input.authorId))) {
      console.warn(`${label} skipped reason=qa_author`);
      return;
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "consultReceived",
      phone,
      profileId: null,
      variables: {
        접수경로: routeLabel(input.route),
        신청자명: input.applicantName,
        접수일시: formatNoticeTime(new Date(input.receivedAt), zone),
      },
      dedupeKey: `consultReceived:${input.table}:${input.rowId}`,
    });
    if (outcome.status === "failed") console.error(`${label} failed`);
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}
