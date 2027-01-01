// 회원 계정이 없는 uwellnow 직원의 작업을 접근 기록에 남기고 보여 주는 값. 계정 발급 스크립트와 접근 로그 화면이 쓴다.

export const UWELLNOW_LOGIN_ID = "uwellnow";

export const isUwellnowEmail = (email: string): boolean =>
  email.endsWith("@uwellnow.com");

export const UWELLNOW_NAME = "uwellnow(운영대행사)";
