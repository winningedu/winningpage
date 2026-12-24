// 멘토 신청 API 계약. 서버(apps/api/_routes/admin/mentor-applications.ts)가 이 모양으로 돌려주고, 브라우저(멘토 신청 화면)가 응답 스키마로 검증한다.

import { z } from "zod";
import { keywordParam } from "#shared/common/keyword.js";
import { pageParam } from "#shared/common/pagination.js";

export type MentorApplication = z.output<typeof mentorApplicationSchema>;

export type MentorApplicationList = z.output<
  typeof mentorApplicationListSchema
>;

export type MentorApplicationExport = z.output<
  typeof mentorApplicationExportSchema
>;

export const mentorApplicationExportQuery = z.object({ q: keywordParam });

export const mentorApplicationListQuery = mentorApplicationExportQuery.extend({
  page: pageParam,
});

// 쓰는 컬럼만 명시하고 나머지는 통과시킨다.
export const mentorApplicationSchema = z.looseObject({
  id: z.string(),
  status: z.string().nullish(),
  proof_file_path: z.string().nullish(),
  proof_file_name: z.string().nullish(),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
});

/** GET /api/admin/mentor-applications/export 응답. 조건에 맞는 전체 행, 최신순. */
export const mentorApplicationExportSchema = z.object({
  items: z.array(mentorApplicationSchema),
});

/** GET /api/admin/mentor-applications 응답. 한 쪽의 행과 조건에 맞는 전체 건수. */
export const mentorApplicationListSchema = mentorApplicationExportSchema.extend(
  {
    total: z.number(),
  },
);
