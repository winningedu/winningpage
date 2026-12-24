// 지정과 수정이 함께 쓰는 입력값. 비워 둔 칸은 빈 문자열이다.
export interface TermForm {
  startDate: string;
  endDate: string;
  timeZone: string;
  phone: string;
  birthDate: string;
  contractParentId: string;
  under14Consent: boolean;
  parentShareConsent: boolean;
}
