// 프리미엄 알림톡. 알림 행은 DB 함수가 업무 데이터와 함께 커밋하고, 여기서는 커밋 뒤에 그 행의 받는 사람에게 보낸다.
// 던지지 않는다. 발송이 실패해도 업무 요청은 성공이고 실패는 발송 이력에 남는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { hasAdminViewPermission } from "#api/_lib/console/proxy.js";
import { must, mustRead } from "#api/_lib/db/must.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import {
  ALIMTALK_TEMPLATES,
  type AlimtalkTemplateKey,
} from "#api/_lib/messaging/alimtalkTemplates.js";
import { canParentView } from "#api/_lib/premium/parentView.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";

interface Target {
  recipient_id: string;
  student_id: string;
  designation_id: string;
  notification_id: string;
  event_key: string;
}

interface Notification {
  templateKey: AlimtalkTemplateKey;
  variables: (
    db: SupabaseClient,
    event: string,
    row: Target,
  ) => Promise<Record<string, string>>;
}

interface Contact {
  name: string | null;
  phone: string | null;
}

interface Designation {
  contract_parent_id: string | null;
  parent_share_consent: boolean;
  released_at: string | null;
  end_date: string;
}

interface ConsultantChange {
  studentId: string;
  tenantId: string;
  schoolYear: number;
  toClassId: string | null;
  baseVersion: number;
}

interface SendLog {
  template_key: string;
  status: string;
  dedupe_key: string | null;
}

const COLUMNS =
  "recipient_id, student_id, designation_id, notification_id, event_key";

function readOne<T>(
  db: SupabaseClient,
  table: string,
  columns: string,
  id: string | number,
): Promise<T | null> {
  return mustRead(
    db.from(table).select(columns).eq("id", id).maybeSingle(),
    table,
  );
}

/** 알림 ID 마다 템플릿과 학생명 밖의 변수. event 는 event_key 의 사건 id 다. */
const NOTIFICATIONS: Record<string, Notification> = {
  "N-01": {
    templateKey: "premiumDesignated",
    variables: async (db, _event, row) => {
      const designation = await readOne<{
        start_date: string;
        end_date: string;
      }>(
        db,
        "premium_designations",
        "start_date, end_date",
        row.designation_id,
      );
      return {
        시작일: calendarDate(designation?.start_date),
        종료일: calendarDate(designation?.end_date),
      };
    },
  },
  "N-03": {
    templateKey: "premiumEnding",
    // 사건은 "지정 id_종료일_남은 일수" 다(ending.ts).
    variables: async (_db, event) => {
      const [, endDate, days = ""] = event.split("_");
      return { 남은일수: days, 종료일: calendarDate(endDate) };
    },
  },
  "N-04": {
    templateKey: "premiumGuide",
    variables: async (db, event) => ({
      서비스명: await materialItem(db, event),
    }),
  },
  "N-06": {
    templateKey: "premiumReport",
    variables: async (db, event) => ({
      리포트명: await materialItem(db, event),
    }),
  },
  "N-07": {
    templateKey: "premiumConsult",
    variables: async (db, event) => {
      const request = await readOne<{ service: string | null }>(
        db,
        "premium_consult_requests",
        "service",
        Number(event),
      );
      return { 상담항목: request?.service ?? "" };
    },
  },
  "N-13": {
    templateKey: "premiumConsultantChanged",
    variables: async (db, event) => ({
      컨설턴트명: await consultantName(db, event),
    }),
  },
};

const PREMIUM_TEMPLATE_KEYS = new Set<string>(
  Object.values(NOTIFICATIONS).map(({ templateKey }) => templateKey),
);

const eventKeyOf = (dedupeKey: string) => dedupeKey.replace(/:resend:\d+$/, "");

/** 같은 알림이 원본이든 재발송이든 keys 안에 있는가. */
function hasEvent(keys: { dedupe_key: string | null }[], eventKey: string) {
  return keys.some(
    ({ dedupe_key }) =>
      dedupe_key === eventKey || dedupe_key?.startsWith(`${eventKey}:resend:`),
  );
}

/**
 * 회원의 발송 이력 logs 안의 log 에 재발송 버튼을 둘지. resendPremiumNotification 이 받지 않을 이력은 거짓이다.
 * 받는 사람 자격, 템플릿 코드, 휴대폰은 누를 때 보고 거절 이유를 알린다.
 */
export function canResend(log: SendLog, logs: SendLog[]) {
  if (
    log.status !== "failed" ||
    !log.dedupe_key ||
    !PREMIUM_TEMPLATE_KEYS.has(log.template_key)
  ) {
    return false;
  }
  const sent = logs.filter(
    (item) => item.status === "sent" && item.template_key === log.template_key,
  );
  return !hasEvent(sent, eventKeyOf(log.dedupe_key));
}

/** date 열의 "2027-01-05" 를 "2027년 1월 5일" 로. 달력 날짜라 시간대 변환은 없다. */
function calendarDate(value: string | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  return `${year}년 ${month}월 ${day}일`;
}

async function materialItem(db: SupabaseClient, id: string) {
  const material = await readOne<{ item: string | null }>(
    db,
    "premium_materials",
    "item",
    id,
  );
  return material?.item ?? "";
}

/** 바뀐 반의 담당 선생님. 반 하나에 담당은 하나다. */
async function consultantName(db: SupabaseClient, changeId: string) {
  const change = await readOne<{ to_class_id: string }>(
    db,
    "enrollment_changes",
    "to_class_id",
    changeId,
  );
  if (!change) return "";
  const assignment = await mustRead<{ teacher_id: string } | null>(
    db
      .from("teacher_class_assignments")
      .select("teacher_id")
      .eq("class_id", change.to_class_id)
      .maybeSingle(),
    "teacher_class_assignments",
  );
  if (!assignment) return "";
  const teacher = await readOne<Contact>(
    db,
    "teachers",
    "name",
    assignment.teacher_id,
  );
  return teacher?.name ?? "";
}

/** 학생은 지정 기록의 휴대폰, 컨설턴트는 선생님 휴대폰, 그 밖은 회원 휴대폰이다. */
async function phoneFor(db: SupabaseClient, row: Target) {
  if (row.recipient_id === row.student_id) {
    const designation = await readOne<Contact>(
      db,
      "premium_designations",
      "phone",
      row.designation_id,
    );
    return designation?.phone;
  }
  // 컨설턴트 계정은 회원 휴대폰이 비어 있고 번호는 선생님 행에 있다.
  if (row.notification_id === "N-07") {
    const teacher = await mustRead<Contact | null>(
      db
        .from("teachers")
        .select("phone")
        .eq("profile_id", row.recipient_id)
        .is("deleted_at", null)
        .maybeSingle(),
      "teachers",
    );
    if (teacher) return teacher.phone;
  }
  const profile = await readOne<Contact>(
    db,
    "profiles",
    "phone",
    row.recipient_id,
  );
  return profile?.phone;
}

async function sendRow(
  db: SupabaseClient,
  row: Target,
  dedupeKey = row.event_key,
) {
  const notification = NOTIFICATIONS[row.notification_id];
  if (!notification) return null;
  const { templateKey, variables } = notification;
  // 심사 전에는 코드가 비어 있다. 보내지 않고 이력도 남기지 않는다(알림함에는 있다).
  if (!getEnv(ALIMTALK_TEMPLATES[templateKey].codeEnv)) return null;
  const [, , event = ""] = row.event_key.split(":");
  const student = await readOne<Contact>(
    db,
    "profiles",
    "name",
    row.student_id,
  );
  return sendAndLog({
    supabaseAdmin: db,
    templateKey,
    phone: await phoneFor(db, row),
    profileId: row.recipient_id,
    variables: {
      학생명: student?.name ?? "",
      ...(await variables(db, event, row)),
    },
    dedupeKey,
    logNoPhone: true,
  });
}

async function sendRows(db: SupabaseClient, find: () => Promise<Target[]>) {
  try {
    const rows = await find();
    // 한 행이 실패해도 나머지 발송이 끝난 뒤에 돌아온다(서버리스는 응답 뒤에 멈출 수 있다).
    const results = await Promise.allSettled(
      rows.map((row) => sendRow(db, row)),
    );
    if (results.some(({ status }) => status === "rejected")) logFailure();
  } catch {
    logFailure();
  }
}

// 오류 내용에 개인정보가 섞일 수 있어 남기지 않는다.
function logFailure() {
  console.error("[premium/notify] 알림톡을 보내지 못했다");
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

/** 지정(N-01)의 사건은 지정 id 다. */
export async function sendDesignationNotifications(
  db: SupabaseClient,
  designationId: string,
): Promise<void> {
  await sendRows(db, () =>
    mustRead(
      db
        .from("premium_notifications")
        .select(COLUMNS)
        .eq("notification_id", "N-01")
        .eq("designation_id", designationId),
      "premium_notifications",
    ),
  );
}

/**
 * 담당 컨설턴트 변경(N-13)의 사건은 enrollment_changes 의 id 다. DB 함수가 id 를 주지 않아
 * 학생과 보낸 버전으로 찾는다. 알림 행은 DB 함수가 프리미엄 반이 바뀐 때만 쓴다.
 */
export async function sendConsultantChangeNotifications(
  db: SupabaseClient,
  change: ConsultantChange,
): Promise<void> {
  // 다른 기관의 반 변경에도 불리므로, 코드가 없는 곳(심사 전, 스쿨멘토)에서는 조회하지 않는다.
  const { codeEnv } = ALIMTALK_TEMPLATES.premiumConsultantChanged;
  if (!getEnv(codeEnv) || !change.toClassId) return;
  await sendRows(db, async () => {
    const applied = await mustRead<{ id: string }[]>(
      db
        .from("enrollment_changes")
        .select("id")
        .eq("student_id", change.studentId)
        .eq("tenant_id", change.tenantId)
        .eq("school_year", change.schoolYear)
        .eq("to_class_id", change.toClassId)
        .eq("base_version", change.baseVersion)
        .eq("status", "applied"),
      "enrollment_changes",
    );
    if (applied.length === 0) return [];
    const rows = await mustRead<Target[]>(
      db
        .from("premium_notifications")
        .select(COLUMNS)
        .eq("student_id", change.studentId)
        .eq("notification_id", "N-13"),
      "premium_notifications",
    );
    return rows.filter((row) =>
      applied.some(({ id }) => row.event_key.endsWith(`:${id}`)),
    );
  });
}

/** N-13 의 바뀐 반이 지금도 학생의 반인지. N-13 은 올해 학적의 반이 바뀔 때만 생긴다. */
async function isCurrentClass(db: SupabaseClient, row: Target) {
  const [, , changeId = ""] = row.event_key.split(":");
  const change = await readOne<{ tenant_id: string; to_class_id: string }>(
    db,
    "enrollment_changes",
    "tenant_id, to_class_id",
    changeId,
  );
  if (!change) return false;
  const tenant = await readOne<{ school_year: number }>(
    db,
    "tenants",
    "school_year",
    change.tenant_id,
  );
  if (!tenant) return false;
  const enrollment = await mustRead<{ class_id: string | null } | null>(
    db
      .from("student_enrollments")
      .select("class_id")
      .eq("student_id", row.student_id)
      .eq("tenant_id", change.tenant_id)
      .eq("school_year", tenant.school_year)
      .maybeSingle(),
    "student_enrollments",
  );
  return enrollment?.class_id === change.to_class_id;
}

/** 상담 요청(N-07)의 받는 사람은 지금도 담당 컨설턴트이거나 프리미엄 지정 권한이 있는 본사 관리자다. */
async function isConsultRecipient(db: SupabaseClient, row: Target) {
  const assigned = must(
    await db.rpc("fn_premium_is_assigned", {
      p_consultant: row.recipient_id,
      p_student: row.student_id,
    }),
    "premium assignment",
  );
  if (assigned) return true;
  const member = await mustRead(
    db
      .from("admin_members")
      .select("profile_id")
      .eq("profile_id", row.recipient_id)
      .eq("status", "active")
      .maybeSingle(),
    "admin_members",
  );
  if (!member) return false;
  return hasAdminViewPermission(db, row.recipient_id, "premiumDesignations");
}

/**
 * 학부모에게 다시 보내기 전에, 알림 행을 만들 때 DB 함수가 쓴 조건을 지금 값으로 다시 본다.
 * 지금의 계약 학부모이고 연결이 승인 상태여야 한다. 자료 알림(N-04, N-06)은 선택 동의와
 * 자료 열람과 같은 학부모 판정(자료를 만든 때 기준)도 통과해야 한다.
 */
async function mayStillReceive(db: SupabaseClient, row: Target) {
  if (row.notification_id === "N-07") return isConsultRecipient(db, row);
  const isStudent = row.recipient_id === row.student_id;
  const designation = await readOne<Designation>(
    db,
    "premium_designations",
    "contract_parent_id, parent_share_consent, released_at, end_date",
    row.designation_id,
  );
  if (!designation || designation.released_at) return false;
  // 종료 예고(N-03)는 종료일이 바뀌면 지난 사건이라 다시 보내지 않는다.
  if (
    row.notification_id === "N-03" &&
    row.event_key.split("_")[1] !== designation.end_date
  ) {
    return false;
  }
  if (row.notification_id === "N-13" && !(await isCurrentClass(db, row))) {
    return false;
  }
  if (isStudent) return true;
  if (designation.contract_parent_id !== row.recipient_id) return false;
  const link = await mustRead(
    db
      .from("parent_child_links")
      .select("parent_id")
      .eq("parent_id", row.recipient_id)
      .eq("student_id", row.student_id)
      .eq("status", "approved")
      .maybeSingle(),
    "parent_child_links",
  );
  if (!link) return false;
  if (row.notification_id !== "N-04" && row.notification_id !== "N-06") {
    return true;
  }
  if (!designation.parent_share_consent) return false;
  const [, , materialId = ""] = row.event_key.split(":");
  const material = await readOne<{ created_at: string }>(
    db,
    "premium_materials",
    "created_at",
    materialId,
  );
  if (!material) return false;
  const { created_at: time } = material;
  return canParentView(db, row.recipient_id, row.student_id, {
    from: time,
    to: time,
  });
}

/**
 * 관리자 재발송. 그 회원의 프리미엄 실패 이력만 받고, 알림 행에서 변수와 휴대폰을 다시 만든다.
 * dedupeKey 에 실패 이력의 id 를 붙여 자동 발송과 겹치지 않고 같은 이력은 한 번만 보낸다.
 */
export async function resendPremiumNotification(
  db: SupabaseClient,
  memberId: string,
  logId: number,
): Promise<
  | "sent"
  | "not_found"
  | "not_allowed"
  | "no_template"
  | "no_phone"
  | "duplicate"
  | "failed"
> {
  const log = await mustRead<{
    template_key: string;
    status: string;
    dedupe_key: string | null;
  } | null>(
    db
      .from("alimtalk_send_logs")
      .select("template_key, status, dedupe_key")
      .eq("id", logId)
      .eq("profile_id", memberId)
      .maybeSingle(),
    "alimtalk_send_logs",
  );
  if (log?.status !== "failed" || !log.dedupe_key) return "not_found";
  const eventKey = eventKeyOf(log.dedupe_key);
  const row = await mustRead<Target | null>(
    db
      .from("premium_notifications")
      .select(COLUMNS)
      .eq("event_key", eventKey)
      .eq("recipient_id", memberId)
      .maybeSingle(),
    "premium_notifications",
  );
  const templateKey = row && NOTIFICATIONS[row.notification_id]?.templateKey;
  if (!row || !templateKey || templateKey !== log.template_key) {
    return "not_found";
  }
  // 같은 알림이 원본이든 재발송이든 한 번 갔으면 다시 보내지 않는다.
  const sentLogs = await mustRead<{ dedupe_key: string | null }[]>(
    db
      .from("alimtalk_send_logs")
      .select("dedupe_key")
      .eq("profile_id", memberId)
      .eq("template_key", log.template_key)
      .eq("status", "sent")
      // _ 는 like 와일드카드이고 "_3" 은 "_30" 의 앞부분이라 아래에서 그대로 다시 견준다.
      .like("dedupe_key", `${eventKey}%`),
    "alimtalk_send_logs",
  );
  if (hasEvent(sentLogs, eventKey) || !(await mayStillReceive(db, row))) {
    return "not_allowed";
  }
  // 보낼 수 없는 이유를 알려 준다. 이력은 남기지 않는다.
  if (!getEnv(ALIMTALK_TEMPLATES[templateKey].codeEnv)) return "no_template";
  if (!(await phoneFor(db, row))?.replace(/[^0-9]/g, "")) return "no_phone";
  // 실패 이력 한 건은 한 번만 다시 보낸다. 두 번째는 dedupeKey 가 겹친다.
  const outcome = await sendRow(db, row, `${eventKey}:resend:${logId}`);
  if (outcome?.status === "skipped") return "duplicate";
  return outcome?.status === "sent" ? "sent" : "failed";
}
