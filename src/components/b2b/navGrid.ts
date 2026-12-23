// 알약 줄과 메가 패널 컬럼이 같은 폭, 간격, 시작점을 쓰도록 한 곳에 둔다.
// 1920 값(9.375rem, 3rem, 25.625rem)에서 메뉴가 보이기 시작하는 1280까지 직선으로 줄인다(결정 20).
// 계정 영역이 겹치지 않게, 오른쪽에 남기는 자리는 1920 시안보다 좁히지 않는다.
export const PILL_W = "clamp(6.75rem, 6.5625vw + 1.5rem, 9.375rem)";
export const PILL_GAP = "clamp(0.5rem, 6.25vw - 4.5rem, 3rem)";
export const NAV_LEFT = "clamp(13.375rem, 30.625vw - 11.125rem, 25.625rem)";
export const HEADER_PAD_X = "clamp(2rem, 13.75vw - 9rem, 7.5rem)";
