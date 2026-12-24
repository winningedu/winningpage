// 프리미엄 지정 DB 함수의 오류를 본사 화면 응답으로 바꾼다. 코드는 supabase/migrations 의 premium_assign 이 정한다.

const RESTORE_REASONS: Record<string, string> = {
  WC197: "이전 소속이 프리미엄 기관이라 되돌리지 못했습니다.",
  WC077: "이전 번호를 다른 학생이 쓰고 있어 되돌리지 못했습니다.",
  WC080: "이전 그룹이 등록되어 있지 않아 되돌리지 못했습니다.",
  WC096: "이전 기관에 같은 휴대폰 번호의 계정이 있어 되돌리지 못했습니다.",
  WC100: "이전 기관에 올해 졸업 기록이 남아 있어 되돌리지 못했습니다.",
  "23505": "이전 기관에 같은 휴대폰 번호의 계정이 있어 되돌리지 못했습니다.",
};

/** 해제가 남긴 restore_error 코드의 이유 문구. 되돌리기가 거절되지 않았으면 null 이다. */
export function restoreReason(code: string | null | undefined): string | null {
  if (!code) return null;
  return RESTORE_REASONS[code] ?? "이전 소속으로 되돌리지 못했습니다.";
}
