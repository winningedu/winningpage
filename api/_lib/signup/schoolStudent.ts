// 스쿨멘토 학생 가입의 비밀번호 규칙. 가입 본문 검증은 shared/signup/school-student.ts 의 zod 스키마가 맡는다.

export const MAX_PASSWORD_LENGTH = 256;

// 위닝 학생 가입 폼(src/pages/signup/StudentForm.tsx)과 같은 규칙: 영문, 숫자, 특수문자 포함 6자 이상.
export function isValidPassword(value: string): boolean {
  return (
    value.length <= MAX_PASSWORD_LENGTH &&
    /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9]).{6,}$/.test(value)
  );
}
