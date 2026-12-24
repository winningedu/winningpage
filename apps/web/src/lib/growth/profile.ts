// 성장설계 셸이 쓰는 학생 학년 라벨(사이드바 "고2").
// 이름은 학생 공용 프로필 API 에서 읽는다(apps/web/src/lib/student-profile/api.ts studentNameQuery).
// 값이 없으면 null 이다. 기본 학년을 만들지 않는다.

const GRADE_LABELS = ["고1", "고2", "고3", "졸업", "N수"] as const;

/** student_profiles 행(부트스트랩 profile)에서 학년 라벨을 꺼낸다. 알 수 없으면 null. */
export function pickGradeLabel(
  profile: Record<string, unknown> | null,
): string | null {
  const grade = profile?.grade;
  return GRADE_LABELS.find((label) => label === grade) ?? null;
}
