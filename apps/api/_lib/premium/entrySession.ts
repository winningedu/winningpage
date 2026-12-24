// 학생 계정 진입 세션을 콘솔 응답으로 만든다. 시작과 지금 열린 진입 읽기가 같은 모양을 준다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { premiumEntryResponseSchema } from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import type { ResolvedConsoleActor } from "#api/_lib/console/actor.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

/** 본사 대행과 학교 관리자는 학생 계정에 들어가지 않는다. */
export function requireHomeroom(actor: ResolvedConsoleActor): void {
  if (actor.kind !== "homeroom") {
    throw new ProblemError(
      403,
      "담임 컨설턴트만 학생 계정에 들어갈 수 있어요.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
}

export async function loadEntry(
  admin: SupabaseClient,
  consultantId: string,
  sessionId: string,
): Promise<z.output<typeof premiumEntryResponseSchema>> {
  const { data: session, error } = await admin
    .from("premium_entry_sessions")
    .select("id, student_id, service, expires_at")
    .eq("id", sessionId)
    .eq("consultant_id", consultantId)
    .single();
  if (error || !session) throw new Error("premium entry session lookup failed");
  const { data: student, error: studentError } = await admin
    .from("profiles")
    .select("name")
    .eq("id", session.student_id)
    .single();
  if (studentError || !student) {
    throw new Error("premium entry student lookup failed");
  }
  return premiumEntryResponseSchema.parse({
    sessionId: session.id,
    studentName: student.name,
    service: session.service,
    expiresAt: new Date(session.expires_at).toISOString(),
  });
}
