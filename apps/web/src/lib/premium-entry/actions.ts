// 진입의 시작, 나가기, 새로고침 때의 확인. 상태가 바뀌면 문서를 새로 연다.

import type { ServiceKey } from "@winning/shared/console/students.js";
import {
  premiumEntryCurrentResponseSchema,
  type premiumEntryEndRequestSchema,
  premiumEntryEndResponseSchema,
  premiumEntryResponseSchema,
  type premiumEntryStartRequestSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";
import {
  clearEntry,
  currentEntry,
  endStudentEntry,
  holdRequests,
  leaveDocument,
  releaseRequests,
  requestsHeld,
  STUDENT_LIST_PATH,
  saveEntry,
} from "@/lib/premium-entry/state";

type StartInput = z.input<typeof premiumEntryStartRequestSchema>;

export const SERVICE_PATHS: Record<StartInput["service"], string> = {
  수행평가: "/app/performance",
  심화탐구: "/app/inquiry",
  자기평가: "/app/selfeval",
};

/** 콘솔의 서비스 키 중 학생 계정으로 들어갈 수 있는 것. */
export const ENTRY_SERVICES: Partial<
  Record<ServiceKey, StartInput["service"]>
> = {
  performance: "수행평가",
  selfeval: "자기평가",
  inquiry: "심화탐구",
};

/** 들어가기와 학생 바꾸기. 실패하면 던지고 화면은 그대로다. */
export async function startStudentEntry(input: StartInput): Promise<void> {
  if (requestsHeld()) return;
  holdRequests();
  try {
    const entry = await api
      .post("console/entry/start", { json: input })
      .json(premiumEntryResponseSchema);
    clearEntry();
    saveEntry(entry);
    leaveDocument(SERVICE_PATHS[entry.service]);
  } catch (error) {
    releaseRequests();
    throw error;
  }
}

/** 나가기. 종료 요청이 실패해도 이 탭은 진입을 끝낸다. 서버의 세션은 만료나 다음 시작 때 닫힌다. */
export async function leaveStudentEntry(): Promise<void> {
  holdRequests();
  try {
    const held = currentEntry();
    if (held) {
      const json: z.input<typeof premiumEntryEndRequestSchema> = {
        sessionId: held.sessionId,
      };
      await api
        .post("console/entry/end", { json })
        .json(premiumEntryEndResponseSchema);
    }
  } catch {
    // 이 탭에 세션 번호가 남지 않으므로 학생으로 나가는 요청은 더 없다.
  }
  clearEntry();
  leaveDocument(STUDENT_LIST_PATH);
}

/** 새로고침한 화면이 진입을 이어 갈 수 있는지 서버에 묻는다. */
export async function verifyStudentEntry(): Promise<void> {
  const held = currentEntry();
  if (!held) return;
  const { entry } = await api
    .get("console/entry")
    .json(premiumEntryCurrentResponseSchema);
  if (
    entry?.sessionId !== held.sessionId &&
    currentEntry()?.sessionId === held.sessionId
  )
    endStudentEntry();
}
