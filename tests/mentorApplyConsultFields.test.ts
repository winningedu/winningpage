// 멘토 지원 화면의 상담 분야 값은 서버 허용 값과 같아야 한다.
import { validateFields } from "@winning/api/_lib/mentor-application/fields.ts";
import { CONSULT_FIELD_OPTIONS } from "@winning/web/src/data/mentorApply.ts";
import { describe, expect, test } from "vitest";

const BODY = {
  name: "홍길동",
  birth_date: "20040101",
  gender: "남",
  email: "mentor@example.com",
  residence_region: "서울",
  university: "가온대",
  major: "수학과",
  admission_year: "2023",
  enrollment_status: "재학",
  admission_history: "현역",
  final_admission_track: "수시",
  exam_results: "합격",
  highschool_region: "서울",
  highschool_name: "가온고",
  highschool_type: "일반고",
  gpa_average: "1.5",
  strongest_field_reason: "경험",
  consult_grades: ["고1"],
  weekly_capacity: "1~2회",
  available_timeslot: "평일 저녁",
  motivation: "동기",
  strengths: "강점",
  ineffective_method: "비효율",
  situation_answer: "상황",
  agree_terms: true,
  agree_privacy: true,
  agree_identity: true,
  agree_ad: true,
  proof_file_path: "2026-12-01/123e4567-e89b-12d3-a456-426614174000.pdf",
  proof_file_name: "증빙.pdf",
};

describe("멘토 지원 상담 분야", () => {
  test("화면의 모든 값을 서버가 받는다", () => {
    const values = validateFields({
      ...BODY,
      consult_fields: CONSULT_FIELD_OPTIONS,
    });
    expect(values.consult_fields).toEqual(CONSULT_FIELD_OPTIONS);
  });

  test("활동 설계 항목을 받는다", () => {
    expect(CONSULT_FIELD_OPTIONS).toContain("수행평가\u00b7활동 설계");
  });

  test("옛 값은 새 지원에서 거절한다", () => {
    expect(() =>
      validateFields({ ...BODY, consult_fields: ["수행평가\u00b7학생부"] }),
    ).toThrow(
      expect.objectContaining({
        extra: expect.objectContaining({ field: "consult_fields" }),
      }),
    );
  });
});
