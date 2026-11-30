// 하위 프로그램 확정 수신(명세 No.161). 송신측인 심화탐구(deep)와 자기평가서(self)가
// 산출물을 확정할 때 이 함수를 부른다(inquiry/finalize, inquiry/session, selfeval/finalize, selfeval/reports).
//
// 중복 확정 규칙(decideMutation 의 program-done 판정):
//   - 항목의 program 과 입력 program 이 다르면 PROGRAM_MISMATCH 로 거절한다.
//   - 이미 완료된 항목에 같은 refId 가 다시 오면 변경 없이 성공(reason duplicate_confirm).
//   - 이미 완료된 항목에 다른 refId 나 수동 완료가 있으면 먼저 확정된 것을 유지하고
//     변경 없이 성공(reason already_done).
//   - 낙관적 잠금에서 경쟁에 지면 CONFLICT 를 돌려 호출측이 다시 부르게 한다.

import type { Db } from "../intake/collectDb.js";
import { decideMutation } from "./mutations.js";
import {
  loadActivityRef,
  loadPlanItem,
  loadPlanReport,
  updatePlanItem,
} from "./planDb.js";
import type { PlanItemRow } from "./types.js";

export interface CompleteInput {
  itemId: string;
  program: "self" | "deep";
  refId: string;
  nowIso?: string;
}

type CompleteFailureCode =
  | "ITEM_NOT_FOUND"
  | "REPORT_NOT_COMPLETED"
  | "REF_NOT_FOUND"
  | "PROGRAM_MISMATCH"
  | "CONFLICT";

export type CompleteResult =
  | { ok: true; changed: boolean; reason?: string; item: PlanItemRow }
  | { ok: false; code: CompleteFailureCode; message: string };

export async function completePlanItemFromProgram(
  db: Db,
  userId: string,
  input: CompleteInput,
): Promise<CompleteResult> {
  const item = await loadPlanItem(db, userId, input.itemId);
  if (!item) {
    return {
      ok: false,
      code: "ITEM_NOT_FOUND",
      message: "실행계획 항목을 찾을 수 없어요.",
    };
  }
  // loadPlanReport 는 완료(completed) 회차만 돌려준다.
  const report = await loadPlanReport(db, userId, item.report_id);
  if (!report) {
    return {
      ok: false,
      code: "REPORT_NOT_COMPLETED",
      message: "완료된 리포트의 항목만 확정할 수 있어요.",
    };
  }
  const decision = decideMutation(
    item,
    {
      action: "program-done",
      itemId: input.itemId,
      program: input.program,
      refId: input.refId,
    },
    input.nowIso ?? new Date().toISOString(),
  );
  if (decision.kind === "reject") {
    return {
      ok: false,
      code: decision.code as CompleteFailureCode,
      message: decision.message,
    };
  }
  // 산출물 참조는 본인의 해당 프로그램 활동 기록이어야 한다.
  if (!(await loadActivityRef(db, userId, input.refId, input.program))) {
    return {
      ok: false,
      code: "REF_NOT_FOUND",
      message: "확정할 산출물을 찾을 수 없어요.",
    };
  }
  if (decision.kind === "noop") {
    return { ok: true, changed: false, reason: decision.reason, item };
  }
  const updated = await updatePlanItem(
    db,
    userId,
    input.itemId,
    decision.patch,
    item.updated_at,
  );
  if (!updated) {
    return {
      ok: false,
      code: "CONFLICT",
      message: "다른 요청이 먼저 바꿨어요. 다시 불러와 주세요.",
    };
  }
  return { ok: true, changed: true, item: updated };
}
