// GET /api/console/service-status 계약(W8 서비스별 현황표). 고른 서비스를 쓰는 학생만 현재 학년도 학년, 반, 번호 순으로 준다.
// detail 은 서비스마다 다른 열 값이라(학습진단 긴급도, 목표관리 달성율 등) 화면이 열마다 읽는다. 서비스 기록이 있어도 읽을 값이 없으면 null 이다.

import { z } from "zod";
import { pageQuerySchema, serviceKeySchema } from "#shared/console/students.js";

export type StatusItem = z.output<typeof statusItemSchema>;

export const serviceStatusQuerySchema = pageQuerySchema.extend({
  service: serviceKeySchema,
  grade: z.string().optional(),
  groupId: z.string().optional(),
  classId: z.string().optional(),
  q: z.string().optional(),
});

const statusItemSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string(),
  number: z.number().nullable(),
  detail: z.record(z.string(), z.unknown()).nullable(),
});

export const serviceStatusResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  /** 집계 기준일(보는 사람 시간대의 오늘). */
  asOf: z.string(),
  orgType: z.string().nullable(),
  items: z.array(statusItemSchema),
});
