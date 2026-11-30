// GET /api/console/coaching 계약. W9 개인종합코칭 화면이 학생 한 명의 코칭 결과를 읽는다.
// 서비스 키는 코칭 아래 라우트(서비스 상세, 리포트 보기)도 함께 쓴다.

import { z } from "zod";

export type ServiceKey = z.output<typeof serviceKeySchema>;

export const serviceKeySchema = z.enum([
  "diagnosis",
  "goal",
  "growth",
  "performance",
  "selfeval",
  "inquiry",
]);
