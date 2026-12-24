/** 이 학년의 학생을 받는 학급인지. 학년 없는 다학년 학급은 누구나 받고, 학년을 안 골랐으면 모두 보인다. */
export const fitsStudent = (c: { grade: string | null }, grade: string) =>
  !grade || c.grade === null || c.grade === grade;
