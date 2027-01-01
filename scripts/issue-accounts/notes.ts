// 발급 엑셀의 안내 칸에 적는 말.

export const NOTE = {
  new: "새 계정",
  existing: "쓰던 계정으로 로그인",
  issuedBefore: "앞 파일의 임시 비밀번호",
  unknown: "발급됐는지 확인하지 못했습니다. 발급을 다시 실행해 확인해야 합니다",
} as const;

const FAILURES: Record<string, string> = {
  INVALID_INPUT: "명단 값이 맞지 않습니다",
  AUTH_FAILED: "로그인 계정을 만들지 못했습니다",
  ID_TAKEN: "아이디를 정하지 못했습니다",
  ALREADY_MEMBER: "이름과 번호가 같은 회원이 이미 있습니다",
  PHONE_TAKEN: "이 휴대폰 번호를 다른 회원이 쓰고 있습니다",
  DB_REFUSED: "회원 정보를 저장할 수 없는 값입니다",
  DB_FAILED: "회원 정보를 저장하지 못했습니다",
  NOT_ISSUED: "학생 계정이 없습니다",
  OTHER_PARENT: "다른 학부모가 이미 연결돼 있습니다",
  PARENT_NOT_LINKED: "학부모 계정이 없어 연결하지 못했습니다",
  LINK_FAILED: "학부모를 연결하지 못했습니다",
  PARENT_FILL_FAILED: "지정 기록에 학부모를 넣지 못했습니다",
};

export const failureText = (code: string): string =>
  FAILURES[code] ?? `처리하지 못했습니다(${code})`;
