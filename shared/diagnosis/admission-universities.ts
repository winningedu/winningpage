// GET /api/diagnosis/admission-universities : 학습진단 스텝5 대학 목록(admission_result_university_index).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로도 읽었다: 뷰는 security_invoker 이고 admission_results 읽기 정책은 is_active = true 행을 anon 에 준다).
// 집계 뷰라 생성 타입이 group by 열도 nullable 로 낸다. 같은 모양을 그대로 둔다.

import { z } from "zod";

export const admissionUniversity = z.object({
  university_key: z.string().nullable(),
  university_name: z.string().nullable(),
});

export const admissionUniversitiesResponse = z.object({
  items: z.array(admissionUniversity),
});

export type AdmissionUniversity = z.output<typeof admissionUniversity>;
