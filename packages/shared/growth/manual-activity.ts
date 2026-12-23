// 성장설계 활동 직접 입력 계약(명세 No.41). POST /api/growth/manual-activity 로 한 행을 넣고,
// DELETE /api/growth/manual-activity 로 본인이 넣은 직접 입력 행을 지운다.
// 글자 수 한도는 화면 검사(apps/web/src/components/growth/collect/manualActivity.ts)와 같다. 정본은 이 스키마다.

import { z } from "zod";
import { HIGH_GRADES } from "#shared/common/grades.js";

export const MANUAL_SHORT_MAX = 100;
/** 학생 한 명이 가진 직접 입력 활동 행의 최대 개수. DB 트리거(fn_activity_records_manual_cap)가 같은 값으로 센다. 넘으면 409 MANUAL_ACTIVITY_LIMIT. */
export const MANUAL_ACTIVITY_MAX = 120;

export const MANUAL_ACTIVITY_ERROR = {
  LIMIT: "MANUAL_ACTIVITY_LIMIT",
} as const;
/** 한도에 닿았을 때 서버 detail 이자, 문구가 비어 와도 화면이 보여 주는 안내. */
export const MANUAL_ACTIVITY_LIMIT_MESSAGE = `직접 입력한 활동은 ${MANUAL_ACTIVITY_MAX}개까지 저장할 수 있어요.`;
export const MANUAL_LONG_MAX = 1000;

const required = (max: number) => z.string().trim().min(1).max(max);
const optional = z.string().max(MANUAL_LONG_MAX).nullable();

export const manualActivityBody = z.object({
  gradeLabel: z.enum(HIGH_GRADES),
  semester: z.union([z.literal(1), z.literal(2)]),
  /** 과목 또는 영역 입력. 서버가 교과, 자율, 동아리, 진로 네 값으로 나눠 넣는다. */
  subjectGroup: required(MANUAL_SHORT_MAX),
  topic: required(MANUAL_SHORT_MAX),
  concept: optional,
  method: optional,
  result: optional,
  limitation: optional,
});

export const manualActivityResponse = z.object({ id: z.guid() });

export const manualActivityDeleteBody = z.object({ id: z.guid() });

export const manualActivityDeleteResponse = z.object({});
