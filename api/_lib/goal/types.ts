// 목표관리 api 도메인에서 둘 이상 파일이 쓰는 타입.

import type { GoalStudentRow } from "../../../src/lib/goal/report/aggregate.js";
import type { Tables } from "../../../src/types/database.types.js";

// fetchStudentRow 는 행을 any 로 돌려준다. 호출부가 onboarded_at 이 있는 행만 리포트 조립으로
// 넘기므로 onboarded_at 은 string 으로 좁힌다.
export type ReportStudent = GoalStudentRow &
  Pick<
    Tables<"goal_students">,
    | "ideal_university"
    | "ideal_department"
    | "min_university"
    | "min_department"
    | "grade"
    | "naesin_scores"
    | "mock_exam_scores"
    | "converted_grade"
    | "current_mogo"
  > & { onboarded_at: string };
