// 학교 학생 가입 화면이 여럿 나눠 쓰는 타입.

// 제출 오류 코드별로 되돌아갈 단계와 문구(사 #102, #106, 결정 75, 81).
// message가 없으면 칸 안의 표시로 충분해 상자를 띄우지 않는다.
export interface SubmitError {
  step: 2 | 3 | 4;
  message?: string;
  hint?: "findId" | "inquiry";
  // 유출된 비밀번호라는 거절. 문구는 상자 대신 비밀번호 칸이 보인다.
  pwnedPassword?: true;
  // 잠긴 카카오 번호가 중복이라는 거절. 이메일 가입 출구를 보이는 기준이다.
  duplicatePhone?: true;
}
