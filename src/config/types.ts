// 숨길 수 있는 신규 서비스 3종의 키. programs.ts 와 sites.ts, routeMiddleware.ts 가 함께 쓴다.
export type GateableProgram = "growth" | "selfeval" | "inquiry";

// 게시판 페이지 상단 배너 이미지. 값이 있는 사이트만 배너를 렌더한다. sites.ts 와 게시판 화면이 함께 쓴다.
export interface BoardBanner {
  src: string;
  alt: string;
  width: number;
  height: number;
}
