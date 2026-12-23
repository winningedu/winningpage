// 학년 라벨 목록. 학적 계약과 화면, 서버가 함께 쓴다.

/** 중1부터 고3까지. 값은 student_enrollments 의 grade CHECK 와 같아야 한다. */
export const SCHOOL_GRADES = [
  "중1",
  "중2",
  "중3",
  "고1",
  "고2",
  "고3",
] as const;

export const HIGH_GRADES = ["고1", "고2", "고3"] as const;
