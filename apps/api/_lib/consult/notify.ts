// 새 문의 접수 담당자 알림톡(결정 25, 32). 받는 사람은 app_settings 한 키의 직원 id 목록이고, 직원마다 profiles 의 번호와
// 시간대를 읽어 그 직원 시간대로 접수 일시를 쓴다. 목록이 비었거나, 더는 본사 관리자가 아니거나, 번호나 시간대가 없는 직원은
// 기본값으로 채우지 않고 그 직원만 건너뛴다. 문의는 이미 저장됐으므로 어떤 경우에도 던지지 않는다.
// 로그에는 테이블, 문의 id, 직원 id, 사유만 적고 번호와 이름은 적지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidTimeZone } from "@winning/core/time/zone.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import { formatNoticeTime } from "#api/_lib/messaging/noticeTime.js";
import { isQaAccount } from "#api/_lib/qaAccount.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

interface RecipientProfile {
  id: string;
  phone: string | null;
  time_zone: string | null;
}

interface ConsultReceivedInput {
  route: "qnaIntro" | "consultRequest";
  table: "qna_posts" | "premium_consult_requests";
  rowId: string;
  applicantName: string;
  receivedAt: string;
  authorId: string | null;
}

/** 새 문의 알림을 받을 직원 id 목록(JSON 배열)을 담는 app_settings 키. */
export const CONSULT_ALERT_RECIPIENTS_KEY = "consult_alert_recipient_ids";

function routeLabel(route: ConsultReceivedInput["route"]): string {
  if (route === "qnaIntro") return "온라인문의 도입 문의";
  return siteConfigOrClosed().features.usageGuide
    ? "이용안내 도입 문의"
    : "프리미엄 상담 신청";
}

async function readRecipientIds(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", CONSULT_ALERT_RECIPIENTS_KEY)
    .maybeSingle();
  if (error) throw error;
  const value = (data as { value: unknown } | null)?.value;
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => typeof id === "string"))];
}

/** 본사 관리자 판정은 관리자 화면의 담당자 후보(/assignees)와 같은 규칙이다. */
async function readActiveAdminIds(
  db: SupabaseClient,
  ids: string[],
): Promise<Set<string>> {
  const { data, error } = await db
    .from("admin_member_directory")
    .select("profile_id")
    .in("profile_id", ids)
    .eq("status", "active");
  if (error) throw error;
  return new Set(
    ((data ?? []) as { profile_id: string }[]).map((row) => row.profile_id),
  );
}

async function readProfiles(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, RecipientProfile>> {
  const { data, error } = await db
    .from("profiles")
    .select("id, phone, time_zone")
    .in("id", ids);
  if (error) throw error;
  return new Map(
    ((data ?? []) as RecipientProfile[]).map((row) => [row.id, row]),
  );
}

/** 직원 한 명에게 보낸다. 건너뛰거나 실패해도 던지지 않아 다음 직원을 막지 않는다. */
async function sendOne(
  db: SupabaseClient,
  input: ConsultReceivedInput,
  label: string,
  recipientId: string,
  isAdmin: boolean,
  profile: RecipientProfile | undefined,
): Promise<void> {
  const tag = `${label} recipient=${recipientId}`;
  try {
    if (!isAdmin) {
      console.warn(`${tag} skipped reason=not_admin`);
      return;
    }
    if (!profile?.phone) {
      console.warn(`${tag} skipped reason=no_phone`);
      return;
    }
    const zone = profile.time_zone;
    if (!isValidTimeZone(zone)) {
      console.warn(`${tag} skipped reason=no_time_zone`);
      return;
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "consultReceived",
      phone: profile.phone,
      profileId: recipientId,
      variables: {
        접수경로: routeLabel(input.route),
        신청자명: input.applicantName,
        접수일시: formatNoticeTime(new Date(input.receivedAt), zone),
      },
      dedupeKey: `consultReceived:${input.table}:${input.rowId}:${recipientId}`,
    });
    if (outcome.status === "failed") console.error(`${tag} failed`);
  } catch (error) {
    console.error(
      `${tag} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}

export async function notifyConsultReceived(
  db: SupabaseClient,
  input: ConsultReceivedInput,
): Promise<void> {
  const label = `[consult] consultReceived table=${input.table} id=${input.rowId}`;
  try {
    if (input.authorId && (await isQaAccount(db, input.authorId))) {
      console.warn(`${label} skipped reason=qa_author`);
      return;
    }
    const ids = await readRecipientIds(db);
    if (ids.length === 0) {
      console.warn(`${label} skipped reason=no_recipients`);
      return;
    }
    const [active, profiles] = await Promise.all([
      readActiveAdminIds(db, ids),
      readProfiles(db, ids),
    ]);
    for (const id of ids) {
      const profile = profiles.get(id);
      await sendOne(db, input, label, id, active.has(id), profile);
    }
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}
