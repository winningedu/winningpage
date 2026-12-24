// 학생이 연결된 학부모 조회 계약. GET /api/mypage/student-parent 의 응답 스키마.
// fn_student_parent 가 돌려주는 pending, approved 연결만 담는다(approved 가 앞). 화면이 쓰는 칸만 싣는다.

import { z } from "zod";

export const studentParentResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      link_id: z.string(),
      link_status: z.string(),
      linked_at: z.string().nullable(),
      parent_name: z.string().nullable(),
    }),
  ),
});
