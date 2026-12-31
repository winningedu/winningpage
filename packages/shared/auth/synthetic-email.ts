// 로그인 아이디로 들어오는 계정(선생님, 발급 계정)의 Auth 이메일은 실제 주소가 아니라 이 도메인의 합성 주소다.

export const SYNTHETIC_DOMAIN = "teacher.schoolmentor.kr";

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return email?.trim().toLowerCase().endsWith(`@${SYNTHETIC_DOMAIN}`) ?? false;
}
