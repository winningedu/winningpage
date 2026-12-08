// 코칭 화면이 쓰는 응답 타입. 서버 응답 계약(shared/console/coaching 아래 스키마)에서 온다.

export type { ServiceDetail } from "../../../../shared/console/coaching/service.js";
export type { PickerStudent } from "../../../../shared/console/coaching/students.js";
export type {
  Axis,
  Coaching,
  ServiceCard,
  ServiceKey,
  Signal,
  Target,
} from "../../../../shared/console/coaching.js";

/** 목록 줄 하나에서 리포트 보기를 열 때 넘기는 줄 정보. 제목은 머리글 제목이고 facts 는 제목을 뺀 칸이다. */
export interface ListedRow {
  title?: string | undefined;
  facts: { label: string; value: string }[];
}

/** 수행평가와 심화탐구 리포트의 두 쪽. */
export type ReportHalf = "design" | "result";

/** 왼쪽 요약 칸의 이름과 값 짝 하나. headline 은 큰 숫자로 보이고 unit 은 그 뒤에 작게 붙는다. */
export interface SummaryNote {
  label: string;
  value: string;
  unit?: string | undefined;
  headline?: boolean | undefined;
}

/** 지금 그려진 리포트 본문에서 찾은 제목 하나. */
export interface ReportHeading {
  /** 같은 글 제목이 여럿이어도 겹치지 않는 목록 키. */
  key: string;
  text: string;
  el: HTMLElement;
}
