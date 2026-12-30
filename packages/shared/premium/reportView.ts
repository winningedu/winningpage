// GET /api/premium/report 계약. 선생님용 리포트 계약의 네 모양에 표지에 쓰는 값을 더한다.
// 수행평가와 심화탐구는 평가 리포트를 빼고 결과 리포트로 최종본(final)을 싣는다.

import { z } from "zod";
import {
  growthReportSchema,
  inquiryReportSchema,
  performanceReportSchema,
  selfevalReportSchema,
} from "#shared/console/coaching/report.js";
import {
  activityFieldsSchema,
  submissionSectionsSchema,
} from "#shared/inquiry/contract.js";
import { areaSchema } from "#shared/selfeval/contract.js";

export type PremiumReportView = z.output<typeof premiumReportViewSchema>;
export type PremiumReportViewService = z.output<
  typeof premiumReportViewServiceSchema
>;

/** 자기평가 리포트는 학생이 처음 열 때 만든다. 아직 없을 때의 404 code 다. */
export const PREMIUM_REPORT_NOT_BUILT = "PREMIUM_REPORT_NOT_BUILT";

/** 학습진단과 목표관리는 학생 화면을 그대로 열어 이 API 를 쓰지 않는다. */
export const premiumReportViewServiceSchema = z.enum([
  "growth",
  "performance",
  "selfeval",
  "inquiry",
]);

export const premiumReportViewQuerySchema = z.object({
  service: premiumReportViewServiceSchema,
  /** MY서비스 목록이 준 id(네 서비스 모두 uuid). 목록에 없으면 404 다. */
  id: z.guid(),
  /** 계약 학부모가 고른 자녀. 학생은 비운다. */
  studentId: z.guid().optional(),
});

// 표지와 파일 이름에 쓰는 값. 학생 화면이 읽는 곳과 같은 곳에서 읽고 없으면 null 이다. 시각은 UTC 다.
const value = z.string().nullable();
const cover = { studentName: value };

export const premiumReportViewSchema = z.discriminatedUnion("service", [
  growthReportSchema.extend({ ...cover, gradeLabel: value, issuedAt: value }),
  // 평가 리포트는 싣지 않는다. 결과는 최종 제출본이다.
  performanceReportSchema.omit({ evaluation: true }).extend({
    ...cover,
    gradeLabel: value,
    topicTitle: value,
    designSavedAt: value,
    finalSavedAt: value,
    final: performanceReportSchema.shape.design,
  }),
  // 결과는 확정 저장 내용(fields)과 최종 본문(sections)이다.
  inquiryReportSchema.omit({ evaluation: true }).extend({
    ...cover,
    gradeLabel: value,
    topicTitle: value,
    completedAt: value,
    final: z
      .object({
        fields: activityFieldsSchema.nullable(),
        sections: submissionSectionsSchema.nullable(),
      })
      .nullable(),
  }),
  // 자기평가서의 표지는 문서 안에 있다. 뒤의 셋은 파일 이름(과목, 활동명, 영역 순서)이다.
  selfevalReportSchema.extend({
    ...cover,
    subject: value,
    activityName: value,
    area: areaSchema.nullable(),
  }),
]);
