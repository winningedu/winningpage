// 학생 계정 진입 세션을 콘솔 응답으로 만든다. 시작과 지금 열린 진입 읽기가 같은 모양을 준다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { premiumEntryResponseSchema } from "@winning/shared/premium/entry.js";
import type { z } from "zod";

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
