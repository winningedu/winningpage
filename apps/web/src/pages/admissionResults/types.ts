// 입결정보 셀렉터 바의 콤보박스 타입. ComboField, SelectorBar, 페이지 셸이 함께 쓴다.

export interface ComboOption {
  key: string;
  label: string;
  meta?: string;
}

export interface ComboValue {
  key: string;
  label: string;
}
