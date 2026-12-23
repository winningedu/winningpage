// 방문 분석 이벤트가 가리키는 서비스 키. 수집 쪽 apps/web/src/lib/analytics.ts 와 서비스 시작, 리포트 저장 화면이 함께 쓴다.
export type AnalyticsService =
  | "diagnosis"
  | "goal"
  | "growth"
  | "performance"
  | "selfeval"
  | "inquiry";
