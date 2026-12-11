// 성장설계 실행계획 항목 상태 변경 규칙(No.161, 164). 순수 함수.
// 학생 직접 update 가드(fn_growth_plan_items_guard_student_update)와 같은 방향의 규칙을 API 에서 먼저 판정한다.

import type {
  PlanItemAction,
  PlanItemRow,
} from "#api/_lib/growth/plan/types.js";

export type MutationDecision =
  | { kind: "update"; patch: Partial<PlanItemRow> }
  | {
      kind: "noop";
      reason:
        | "already_done"
        | "already_pending"
        | "same_deadline"
        | "duplicate_confirm";
    }
  | { kind: "reject"; code: string; message: string };

export function decideMutation(
  item: PlanItemRow,
  action: PlanItemAction,
  nowIso: string,
): MutationDecision {
  switch (action.action) {
    case "check": {
      if (action.done) {
        if (item.status === "done")
          return { kind: "noop", reason: "already_done" };
        return {
          kind: "update",
          patch: {
            status: "done",
            done_source_program: "manual",
            done_ref_id: null,
            done_at: nowIso,
          },
        };
      }
      if (item.status === "pending") {
        return { kind: "noop", reason: "already_pending" };
      }
      if (
        item.done_source_program === "self" ||
        item.done_source_program === "deep"
      ) {
        return {
          kind: "reject",
          code: "PROGRAM_DONE_LOCKED",
          message: "하위 프로그램에서 확정된 항목은 여기서 되돌릴 수 없어요",
        };
      }
      return {
        kind: "update",
        patch: {
          status: "pending",
          done_source_program: null,
          done_ref_id: null,
          done_at: null,
        },
      };
    }
    case "set-deadline": {
      if (item.period !== "course_selection") {
        return {
          kind: "reject",
          code: "DEADLINE_NOT_ALLOWED",
          message: "마감일은 과목 선택 시기 항목에만 정할 수 있어요",
        };
      }
      if (item.deadline === action.deadline) {
        return { kind: "noop", reason: "same_deadline" };
      }
      return { kind: "update", patch: { deadline: action.deadline } };
    }
    case "program-done": {
      if (item.program !== action.program) {
        return {
          kind: "reject",
          code: "PROGRAM_MISMATCH",
          message: "이 항목을 맡은 프로그램이 아니에요",
        };
      }
      if (item.status === "done") {
        if (item.done_ref_id === action.refId) {
          return { kind: "noop", reason: "duplicate_confirm" };
        }
        // 이미 완료된 항목은 먼저 확정된 것을 유지한다(수동 완료, 다른 산출물 모두).
        return { kind: "noop", reason: "already_done" };
      }
      return {
        kind: "update",
        patch: {
          status: "done",
          done_source_program: action.program,
          done_ref_id: action.refId,
          done_at: nowIso,
        },
      };
    }
  }
}
