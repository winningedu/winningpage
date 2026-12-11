// GET /api/console/coaching/service 계약. W9a 서비스 상세 창. 서비스마다 같은 모양이라 화면이 한 가지로 그린다.
// 지표(metrics), 표(table), 상담 포인트(points)만 쓰고, 없는 자료는 그 칸을 만들지 않는다.

import { z } from "zod";
import { serviceKeySchema } from "#shared/console/coaching.js";

export type ServiceDetail = z.output<typeof serviceDetailSchema>;
export type DiagnosisBar = z.output<typeof diagnosisBarSchema>;

export const coachingServiceQuerySchema = z.object({
  studentId: z.string().min(1),
  service: serviceKeySchema,
});

/** 리포트 목록 줄 하나가 연 수 있는 리포트. design 은 설계 리포트가 있는 서비스(수행평가, 심화탐구)에만 있다. */
const rowReportSchema = z.object({
  id: z.string(),
  design: z.boolean().optional(),
  result: z.boolean(),
});

const detailTableSchema = z.object({
  heading: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  /** 리포트 목록 표: rows 와 같은 순서로 줄마다 id 와 리포트 유무를 싣는다. */
  rowReports: z.array(rowReportSchema).optional(),
});

const diagnosisBarSchema = z.object({
  group: z.enum(["execution", "readiness"]),
  name: z.string(),
  score: z.number(),
  status: z.string(),
  firstStep: z.string(),
  /** 목표선(75점). 학습 실행 역량 줄에만 있다. */
  target: z.number().optional(),
});

export const serviceDetailSchema = z.object({
  service: serviceKeySchema,
  title: z.string(),
  metrics: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      sub: z.string().optional(),
    }),
  ),
  table: detailTableSchema.nullable(),
  points: z.array(z.string()),
  /** 학습진단 창: 요약 문장, 영역 줄, 우선순위 표. */
  summary: z.string().optional(),
  bars: z.array(diagnosisBarSchema).optional(),
  secondTable: detailTableSchema.optional(),
  /** 목표관리 창: 목표대학 확률은 상담 참고 지표라는 안내. */
  notice: z.string().optional(),
});

export const coachingServiceResponseSchema = z.object({
  detail: serviceDetailSchema,
});
