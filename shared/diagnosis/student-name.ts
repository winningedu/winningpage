// GET /api/diagnosis/student-name : 로그인한 본인의 프로필 이름(리포트 PDF 파일명에 쓴다).
// 본인 행만 읽는다(옛 RLS profiles_select_own: auth.uid() = id). 이름이 없으면 null 이다.

import { z } from "zod";

export const studentNameResponse = z.object({ name: z.string().nullable() });
