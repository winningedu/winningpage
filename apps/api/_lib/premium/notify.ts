// 프리미엄 알림톡. 알림 행은 DB 함수가 업무 데이터와 함께 커밋하고, 여기서는 커밋 뒤에 그 행의 받는 사람에게 보낸다.
// 던지지 않는다. 발송이 실패해도 업무 요청은 성공이고 실패는 발송 이력에 남는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mustRead } from "#api/_lib/db/must.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import {
  ALIMTALK_TEMPLATES,
  type AlimtalkTemplateKey,
} from "#api/_lib/messaging/alimtalkTemplates.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";

const TEMPLATE_BY_ID: Record<string, AlimtalkTemplateKey> = {
  "N-04": "premiumGuide",
  "N-06": "premiumReport",
};

const COLUMNS =
  "recipient_id, student_id, designation_id, notification_id, event_key";

interface NotificationRow {
  recipient_id: string;
  student_id: string;
  designation_id: string;
  notification_id: string;
  event_key: string;
}

interface Contact {
  name: string | null;
  phone: string | null;
}

function readOne<T>(
  db: SupabaseClient,
  table: string,
  columns: string,
  id: string,
): Promise<T | null> {
  return mustRead(
    db.from(table).select(columns).eq("id", id).maybeSingle(),
    table,
  );
}

async function variablesFor(
  db: SupabaseClient,
  row: NotificationRow,
): Promise<Record<string, string>> {
  const [, , event = ""] = row.event_key.split(":");
  const student = await readOne<Contact>(
    db,
    "profiles",
    "name",
    row.student_id,
  );
  const material = await readOne<{ item: string | null }>(
    db,
    "premium_materials",
    "item",
    event,
  );
  const item = material?.item ?? "";
  return {
    학생명: student?.name ?? "",
    서비스명: item,
    리포트명: item,
  };
}

/** 학생은 지정 기록의 휴대폰, 그 밖의 받는 사람은 회원 휴대폰이다. */
async function phoneFor(db: SupabaseClient, row: NotificationRow) {
  const owner =
    row.recipient_id === row.student_id
      ? readOne<Contact>(
          db,
          "premium_designations",
          "phone",
          row.designation_id,
        )
      : readOne<Contact>(db, "profiles", "phone", row.recipient_id);
  return (await owner)?.phone;
}

async function sendRow(db: SupabaseClient, row: NotificationRow) {
  const templateKey = TEMPLATE_BY_ID[row.notification_id];
  // 심사 전에는 코드가 비어 있다. 보내지 않고 이력도 남기지 않는다(알림함에는 있다).
  if (!templateKey || !getEnv(ALIMTALK_TEMPLATES[templateKey].codeEnv)) return;
  await sendAndLog({
    supabaseAdmin: db,
    templateKey,
    phone: await phoneFor(db, row),
    profileId: row.recipient_id,
    variables: await variablesFor(db, row),
    dedupeKey: row.event_key,
  });
}

async function sendRows(
  db: SupabaseClient,
  find: () => Promise<NotificationRow[]>,
) {
  try {
    const rows = await find();
    await Promise.all(rows.map((row) => sendRow(db, row)));
  } catch {
    console.error("[premium/notify] 알림톡을 보내지 못했다");
  }
}

/** 이번 요청이 새로 넣은 알림 행(DB 함수가 돌려준 id)만 보낸다. */
export async function sendPremiumNotifications(
  db: SupabaseClient,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  await sendRows(db, () =>
    mustRead(
      db.from("premium_notifications").select(COLUMNS).in("id", ids),
      "premium_notifications",
    ),
  );
}
