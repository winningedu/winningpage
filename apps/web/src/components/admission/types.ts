// 대입모집요강 표 골격 모델의 타입. tableModel, 표시 슬롯, 편집 슬롯이 함께 쓴다.
// tableModel.ts 가 CellDesc 와 HeaderCellDesc 를 다시 내보내므로 에디터의 기존 import 경로는 그대로다.

/** 셀 종류 판정 결과. admissionLayout.getCellKind 가 정한다. */
export type CellKind = "text" | "badge" | "chips";

// admissionDoc.js의 Cell은 필드가 필수(text:string 등)지만, 이 모델은 실데이터의
// 느슨한 형태(text?/badge?/chips? 전부 선택)까지 받아들인다. describeCell이
// block.rows[][]를 그대로 통과시키므로 원본 JSDoc과 같은 완화형을 유지한다.
export type Cell =
  | string
  | { text?: string; badge?: "minimumHas" | "minimumNone" }
  | { chips?: { label: string; value: string }[] };

/** 헤더 한 칸. 골격 컴포넌트가 <th>에 그대로 편다. */
export interface HeaderCellDesc {
  key: string; // 현행 React key를 그대로 재현한다.
  kind: "column" | "group";
  colIdx: number | null; // kind==='group'이면 null
  groupIdx?: number;
  label: string;
  className: string | undefined; // 'fixed-head' | 'recruit-group-head' | undefined
  rowSpan: number | undefined; // ⚠ 현행이 안 찍으면 반드시 undefined
  colSpan: number | undefined; // ⚠ 현행 계산 그대로. "1이면 생략" 최적화 금지
}

/**
 * 셀 안쪽 리프. leaf가 "무엇으로 감쌀지", 나머지가 "무엇을 넣을지"다.
 * 리터럴 텍스트 자리는 항상 `text || fallback`으로 확정된다(현행 5개 렌더러가
 * 전부 `{cellText || 폴백}` 또는 `{cellText ? cellText : muted}` 꼴이다).
 */
export interface CellViewDesc {
  leaf: "badge" | "chips" | "changePlain" | "literal" | "muted";
  text: string; // 셀에서 뽑은 원문(없으면 '')
  badge: "has" | "none" | null;
  chips: { label: string; value: string }[] | null;
  fallback: string; // text가 빈 값일 때 대신 넣을 리터럴('' = 폴백 없음)
}

/**
 * 바디 셀 한 칸. 뷰가 필요한 것(view)과 편집이 필요한 것(edit)을 하위 객체로
 * 분리한다, 한 객체에 섞으면 "이 필드는 누구 것인가"를 매번 추론해야 한다.
 */
export interface CellDesc {
  rowIdx: number;
  colIdx: number;
  role: string | undefined;
  className: string | undefined; // ⚠ ''(selection/change) vs undefined(generic/recruitExact) 구분 보존
  raw: Cell;
  view: CellViewDesc;
  edit: { kind: CellKind };
}
