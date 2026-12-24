// 이용 종료 예고(N-03). 종료 30일 전과 7일 전에 학생과 계약 학부모에게 알린다.
// 날짜는 지정 기록의 시간대로 센다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysYmd, ymdIn } from "@winning/core/time/day.js";
import { localDateTimeIn } from "@winning/core/time/localDateTime.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { must, mustRead } from "#api/_lib/db/must.js";
import { sendPremiumNotifications } from "#api/_lib/premium/notify.js";

interface Ending {
  id: string;
  student_id: string;
  contract_parent_id: string | null;
  start_date: string;
  end_date: string;
  time_zone: string;
}

const NOTICE_DAYS = [30, 7];
// 이 시각부터 그날 안이면 보낸다. 10시대 실행이 빠져도 다음 실행이 따라잡는다.
const NOTICE_HOUR = "10";

/** 현지 날짜는 UTC 날짜와 하루까지 어긋난다. DB 에서는 그 종료일만 먼저 거른다. */
function candidateEndDates(now: Date): string[] {
  const today = ymdIn(now, "UTC");
  return NOTICE_DAYS.flatMap((days) =>
    [-1, 0, 1].map((shift) => addDaysYmd(today, days + shift)),
  );
}

function dueDays({ start_date, end_date, time_zone }: Ending, now: Date) {
  const [today = "", time = ""] = localDateTimeIn(now, time_zone).split("T");
  if (time < NOTICE_HOUR || today < start_date) return undefined;
  return NOTICE_DAYS.find((days) => addDaysYmd(today, days) === end_date);
}

/** 학생과, 연결이 승인된 계약 학부모. */
async function recipientsOf(db: SupabaseClient, row: Ending) {
  if (!row.contract_parent_id) return [row.student_id];
  const link = await mustRead(
    db
      .from("parent_child_links")
      .select("parent_id")
      .eq("parent_id", row.contract_parent_id)
      .eq("student_id", row.student_id)
      .eq("status", "approved")
      .maybeSingle(),
    "parent_child_links",
  );
  return link ? [row.student_id, row.contract_parent_id] : [row.student_id];
}

/** 알림 행을 넣고, 이번에 새로 들어간 행만 보낸다. 넣은 수를 돌려준다. */
async function notifyOne(db: SupabaseClient, row: Ending, days: number) {
  const student = await mustRead<{ name: string | null } | null>(
    db.from("profiles").select("name").eq("id", row.student_id).maybeSingle(),
    "profiles",
  );
  const recipients = await recipientsOf(db, row);
  const results = await Promise.allSettled(
    recipients.map(async (recipient) =>
      must<string | null>(
        await db.rpc("fn_premium_notify", {
          p_notification_id: "N-03",
          // notify.ts 는 event_key 의 세 번째 조각에서 종료일과 남은 일수를 읽는다.
          p_event: `${row.id}_${row.end_date}_${days}`,
          p_student: row.student_id,
          p_recipient: recipient,
          p_content: `${student?.name ? `${student.name} ` : ""}학생의 위닝에듀 프리미엄 이용 기간이 ${days}일 남았습니다.`,
        }),
        "fn_premium_notify",
      ),
    ),
  );
  // 새로 들어간 행은 여기서 보내지 않으면 다음 실행이 다시 보내지 않는다. 먼저 보낸다.
  const added = results.flatMap((r) =>
    r.status === "fulfilled" && r.value ? [r.value] : [],
  );
  await sendPremiumNotifications(db, added);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return added.length;
}

export async function notifyPremiumEnding(db: SupabaseClient, now: Date) {
  const rows = await fetchAllRows<Ending>((from, to) =>
    db
      .from("premium_designations")
      .select(
        "id, student_id, contract_parent_id, start_date, end_date, time_zone",
      )
      .is("released_at", null)
      .in("end_date", candidateEndDates(now))
      .order("id")
      .range(from, to),
  );
  let notified = 0;
  const errors: unknown[] = [];
  for (const row of rows) {
    const days = dueDays(row, now);
    if (!days) continue;
    // 한 지정의 실패가 뒤의 지정을 막지 않는다. 다 돈 뒤에 크론을 실패로 돌린다.
    try {
      notified += await notifyOne(db, row, days);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return notified;
}
