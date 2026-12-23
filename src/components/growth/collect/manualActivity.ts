// 활동 직접 입력(시안 646:3001, 명세 No.41). 저장과 삭제는 서버 라우트(POST, DELETE /api/growth/manual-activity)가 한다.
// 서버는 본인 manual 행만 넣고 지우며 draft 로 넣는다. 집계와 판정은 서버 summary 가 다시 계산한다.

import { HIGH_GRADES } from "@winning/shared/common/grades.js";
import {
  MANUAL_LONG_MAX,
  MANUAL_SHORT_MAX,
  type manualActivityBody,
  manualActivityDeleteResponse,
  manualActivityResponse,
} from "@winning/shared/growth/manual-activity.js";
import type { z } from "zod";
import type { HighGrade } from "@/lib/growth/api";
import { api } from "@/lib/http/client";

export interface ManualForm {
  gradeLabel: HighGrade | "";
  semester: "1" | "2" | "";
  subjectGroup: string;
  topic: string;
  concept: string;
  method: string;
  result: string;
  limitation: string;
}

export interface ManualValue {
  gradeLabel: HighGrade;
  semester: 1 | 2;
  subjectGroup: string;
  topic: string;
  concept: string | null;
  method: string | null;
  result: string | null;
  limitation: string | null;
}

export type ManualField = keyof ManualForm;

export const GRADE_OPTIONS: readonly HighGrade[] = HIGH_GRADES;
export const SEMESTER_OPTIONS = ["1", "2"] as const;

export const EMPTY_MANUAL_FORM: ManualForm = {
  gradeLabel: "",
  semester: "",
  subjectGroup: "",
  topic: "",
  concept: "",
  method: "",
  result: "",
  limitation: "",
};

const REQUIRED_MESSAGE: Partial<Record<ManualField, string>> = {
  gradeLabel: "학년을 골라 주세요.",
  semester: "학기를 골라 주세요.",
  subjectGroup: "과목 또는 영역을 적어 주세요.",
  topic: "주제를 적어 주세요.",
};

export function validateManualForm(
  form: ManualForm,
):
  | { ok: true; value: ManualValue }
  | { ok: false; errors: Partial<Record<ManualField, string>> } {
  const errors: Partial<Record<ManualField, string>> = {};
  const text = (field: ManualField) => form[field].trim();

  for (const [field, message] of Object.entries(REQUIRED_MESSAGE) as [
    ManualField,
    string,
  ][]) {
    if (text(field) === "") errors[field] = message;
  }
  const limits: [ManualField, number][] = [
    ["subjectGroup", MANUAL_SHORT_MAX],
    ["topic", MANUAL_SHORT_MAX],
    ["concept", MANUAL_LONG_MAX],
    ["method", MANUAL_LONG_MAX],
    ["result", MANUAL_LONG_MAX],
    ["limitation", MANUAL_LONG_MAX],
  ];
  for (const [field, max] of limits) {
    if (!errors[field] && text(field).length > max) {
      errors[field] = `${max}자까지 적을 수 있어요.`;
    }
  }
  if (
    Object.keys(errors).length > 0 ||
    form.gradeLabel === "" ||
    form.semester === ""
  ) {
    return { ok: false, errors };
  }
  const optional = (field: ManualField) => text(field) || null;
  return {
    ok: true,
    value: {
      gradeLabel: form.gradeLabel,
      semester: form.semester === "1" ? 1 : 2,
      subjectGroup: text("subjectGroup"),
      topic: text("topic"),
      concept: optional("concept"),
      method: optional("method"),
      result: optional("result"),
      limitation: optional("limitation"),
    },
  };
}

export const SAVE_FAILED_MESSAGE =
  "활동을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
export const DELETE_FAILED_MESSAGE =
  "활동을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.";

/** 서버가 id 를 돌려주면 저장된 것이다. 실패는 ApiError 로 던진다. */
export function saveManualActivity(value: ManualValue) {
  return api
    .post("growth/manual-activity", {
      json: value satisfies z.input<typeof manualActivityBody>,
    })
    .json(manualActivityResponse);
}

export function removeManualActivity(id: string) {
  return api
    .delete("growth/manual-activity", { json: { id } })
    .json(manualActivityDeleteResponse);
}
