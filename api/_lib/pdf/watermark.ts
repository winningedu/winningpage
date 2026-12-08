// 서버가 PDF 문서에 열람자 워터마크를 넣는다. 클라이언트가 보낸 html 은 믿지 않으므로 정리(sanitizePrintHtml)한 뒤에 넣는다.
//
// position: fixed 요소는 Chromium 인쇄(page.pdf)에서 쪽마다 반복해서 그려진다. 겹침 칸이 쪽 크기를 채우고
// 같은 글을 여러 번 깔아, 어느 쪽을 잘라 내도 이름이 남는다. 넣는 글은 모두 이스케이프한다.

export interface WatermarkViewer {
  name: string;
  /** 본사 대행처럼 로그인 아이디가 없으면 null 이다. */
  loginId: string | null;
  /** 표시용 날짜(열람자 시간대 기준 YYYY-MM-DD). */
  date: string;
}

const TILE_COUNT = 24;

const WATERMARK_CSS = `
  .wm-overlay {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 2147483647;
    overflow: hidden;
    pointer-events: none;
  }
  .wm-overlay > div {
    position: absolute;
    top: -20%;
    left: -20%;
    width: 140%;
    height: 140%;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    align-content: space-around;
    text-align: center;
    font-size: 1rem;
    font-weight: 600;
    color: rgba(0, 0, 0, 0.12);
    transform: rotate(-12deg);
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function injectWatermark(html: string, viewer: WatermarkViewer): string {
  const text = escapeHtml(
    `${viewer.name} ${viewer.loginId ?? ""} ${viewer.date}`
      .replace(/\s+/g, " ")
      .trim(),
  );
  const tiles = Array.from(
    { length: TILE_COUNT },
    () => `<span>${text}</span>`,
  );
  const overlay = `<style>${WATERMARK_CSS}</style><div class="wm-overlay" aria-hidden="true"><div>${tiles.join("")}</div></div>`;
  const bodyClose = html.lastIndexOf("</body>");
  if (bodyClose === -1) return `${html}${overlay}`;
  return `${html.slice(0, bodyClose)}${overlay}${html.slice(bodyClose)}`;
}
