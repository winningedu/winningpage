// 성장설계 리포트 완료 알림톡(No.111). 연결된 학부모에게만 보낸다.
// 학부모 조회는 목표관리 선례(resolveParentRecipients)를 그대로 쓴다.
// 카카오 템플릿 등록과 승인 전에는 발송이 실패 로그로 남는다.
//
// 버튼 주소는 템플릿이 사이트 www 와 경로 변수(학생ID, 리포트ID)로 만든다(승인본 UO_3143).

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { ymdIn } from "@winning/core/time/day.js";
import { must } from "#api/_lib/db/must.js";
import { resolveParentRecipients } from "#api/_lib/goal/reportNotify.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import type { Db } from "#api/_lib/types.js";

interface GrowthDoneVariablesInput {
  studentName: string;
  issuedAt: string;
  studentId: string;
  reportId: string;
  timeZone: string;
}

export type GrowthNotifyOutcome =
  | { sent: true; count: number }
  | { sent: false; reason: "no_parent" };

/** ISO 시각을 수신자 시간대 기준 'YYYY.MM.DD'. */
export function formatIssuedDate(iso: string, timeZone: string): string {
  return ymdIn(iso, timeZone).replace(/-/g, ".");
}

export function buildGrowthDoneVariables(
  input: GrowthDoneVariablesInput,
): Record<string, string> {
  return {
    학생이름: input.studentName,
    발행일: formatIssuedDate(input.issuedAt, input.timeZone),
    학생ID: input.studentId,
    리포트ID: input.reportId,
  };
}

export async function notifyGrowthReportDone(
  db: Db,
  studentId: string,
  reportId: string,
): Promise<GrowthNotifyOutcome> {
  // 발행일과 학생 시간대는 학부모 조회와 상관없이 정해지므로 함께 시작한다. 학부모가 없으면 쓰지 않고, 오류는 읽던 순서대로 낸다.
  const issuedRead = startEarly(
    db
      .from("growth_reports")
      .select("created_at, issued_at")
      .eq("id", reportId)
      .eq("profile_id", studentId)
      .maybeSingle(),
  );
  const zoneRead = startEarly(
    db.from("profiles").select("time_zone").eq("id", studentId).maybeSingle(),
  );
  const readIssued = async () => {
    const row = must(await issuedRead, "growth_reports 조회 실패") as {
      created_at: string;
      issued_at: string | null;
    } | null;
    if (!row?.issued_at)
      throw new Error("완료된 회차의 발행일을 찾지 못했어요.");
    return { createdAt: row.created_at, issuedAt: row.issued_at };
  };
  // 판정 구간은 학부모가 있을 때만 읽는다.
  const recipients = await resolveParentRecipients(
    db,
    [studentId],
    async () => {
      const { createdAt, issuedAt } = await readIssued();
      return { from: createdAt, to: issuedAt };
    },
  );
  if (recipients.length === 0) return { sent: false, reason: "no_parent" };

  const { issuedAt } = await readIssued();

  // 발행일 문구는 리포트 주인인 학생의 시간대 기준이다.
  const student = must(await zoneRead, "profiles 조회 실패") as {
    time_zone: string;
  } | null;
  if (!student) throw new Error("학생 프로필을 찾지 못했어요.");

  const judged = recipients.filter((r) => !r.judgeError);
  for (const r of judged) {
    await sendAndLog({
      supabaseAdmin: db,
      templateKey: "growthReportDone",
      phone: r.parentPhone,
      profileId: r.parentProfileId,
      variables: buildGrowthDoneVariables({
        studentName: r.studentName,
        issuedAt,
        studentId,
        reportId,
        timeZone: student.time_zone,
      }),
      // 학부모가 둘이면 같은 키로 둘째가 중복 처리돼 빠지므로 학부모별로 가른다.
      dedupeKey: `growth-report-done:${reportId}:${r.parentProfileId}`,
    });
  }
  // 판정을 읽지 못한 학부모가 있으면 나머지를 보낸 뒤 알린다. 호출부(advance.ts)가 실패로 남긴다.
  const failed = recipients.find((r) => r.judgeError);
  if (failed) throw new Error(failed.judgeError);
  return { sent: true, count: judged.length };
}
