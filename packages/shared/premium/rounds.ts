// 본사의 학생 자료 요약, 회차 만들기, 옵션 등록과 해제 계약(/api/admin/premium-designations/students/:id).

import { z } from "zod";
import { PREMIUM_ITEMS } from "#shared/premium/items.js";

export type PremiumMaterialSummary = z.output<
  typeof premiumMaterialSummarySchema
>;

// DB 열이 smallint 다. 학년도 값은 고르는 화면이 정한다.
const schoolYear = z.number().int().positive().max(32767);

export const premiumSummaryQuery = z.object({
  /** 비우면 프리미엄 기관의 지금 학년도다. */
  schoolYear: z.coerce.number().pipe(schoolYear).optional(),
});

/** 콘솔과 학생, 학부모 라우트는 학생 id 를 주소가 아니라 query 로 받는다. */
export const premiumStudentSummaryQuery = premiumSummaryQuery.extend({
  studentId: z.guid(),
});
export const premiumViewedSummaryQuery = premiumStudentSummaryQuery.partial({
  studentId: true,
});

// 정기 항목만, 상수의 회차 수까지.
const regularRound = z
  .object({ item: z.string(), round: z.int().min(1) })
  .refine(({ item, round }) =>
    PREMIUM_ITEMS.some(
      (entry) =>
        entry.kind === "정기" &&
        entry.item === item &&
        round <= entry.rounds.length,
    ),
  );

/** POST /rounds 본문. 이미 있는 회차는 건너뛴다. */
export const premiumRoundsSchema = z.object({
  schoolYear,
  rounds: z.array(regularRound).min(1),
});

/** PUT /options 본문. 옵션 항목만 받고 회차는 늘 1 이다. */
export const premiumOptionSchema = z.object({
  schoolYear,
  item: z.enum(
    PREMIUM_ITEMS.filter((entry) => entry.kind === "옵션").map(
      (entry) => entry.item,
    ),
  ),
  status: z.enum(["등록", "해제"]),
});

/** POST /api/premium/consult-request/option 본문. */
export const premiumOptionConsultSchema = premiumOptionSchema.pick({
  item: true,
});

export const premiumMaterialSummarySchema = z.object({
  schoolYear,
  items: z.array(
    z.object({
      item: z.string(),
      /** 상수의 회차 순서다. 만들지 않은 회차는 roundId 와 status 가 null 이다. */
      rounds: z.array(
        z.object({
          round: z.number(),
          roundId: z.string().nullable(),
          status: z.enum(["등록", "해제"]).nullable(),
          materialCount: z.number(),
          lastUploadedAt: z.string().nullable(),
        }),
      ),
    }),
  ),
});
