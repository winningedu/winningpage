// 프리미엄 MY서비스 계약(GET /api/premium/my-services).

import { z } from "zod";
import { serviceKeySchema } from "#shared/console/students.js";
import { serviceProgressSchema } from "#shared/premium/serviceProgress.js";

export type PremiumReport = z.output<typeof premiumReportSchema>;

export const premiumReportSchema = z.object({
  service: serviceKeySchema,
  /** 결과 화면 주소에 넣는 값. 목표관리는 화면이 id 없이 연다. */
  id: z.string().nullable(),
  completedAt: z.string(),
});

export type PremiumMyServices = z.output<typeof premiumMyServicesSchema>;

export const premiumMyServicesSchema = z.object({
  student: z.object({ name: z.string() }),
  period: z.object({ startDate: z.string(), endDate: z.string() }),
  /** 종료일은 0. 60일보다 많이 남았으면 null. */
  dday: z.number().nullable(),
  /** 처리 전인 재등록 상담 요청이 있다. */
  renewalRequested: z.boolean(),
  // 선택 동의가 없는 계약 학부모의 응답에는 아래 두 칸이 아예 없다.
  progress: z.record(serviceKeySchema, serviceProgressSchema).optional(),
  /** 완료한 리포트, 최신순. 표의 결과리포트 칸, 리포트 수, 이력이 이 목록 하나를 쓴다. */
  reports: z.array(premiumReportSchema).optional(),
});

/** GET /api/premium/children: 계약 학부모가 고를 수 있는 자녀. */
export const premiumChildrenSchema = z.object({
  children: z.array(z.object({ id: z.string(), name: z.string() })),
});
