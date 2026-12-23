import { describe, expect, it } from "vitest";
import {
  HEADER_PAD_X,
  NAV_LEFT,
  PILL_GAP,
  PILL_W,
} from "@/components/b2b/navGrid";

const CLAMP =
  /^clamp\(([\d.]+)rem, ([\d.]+)vw(?: ([+-]) ([\d.]+)rem)?, ([\d.]+)rem\)$/;

// clamp 문자열을 읽어 뷰포트 폭(px)에서의 rem 값을 계산한다. 다른 형태는 throw.
function remAt(value: string, viewport: number) {
  const match = CLAMP.exec(value);
  if (!match) throw new Error(`지원하지 않는 형태: ${value}`);
  const [, min, vw, sign, offset = "0", max] = match;
  const preferred =
    (Number(vw) * viewport) / 100 / 16 +
    (sign === "-" ? -Number(offset) : Number(offset));
  return Math.min(Math.max(preferred, Number(min)), Number(max));
}

const WIDTHS = [1280, 1366, 1440, 1536, 1600, 1728, 1919, 1920, 2560];
const MENU_GROUPS = 5;
const LOGO_W = 9.881;
// 1920 시안이 계정 영역에 남기는 자리(rem).
const ACCOUNT_SPACE = 28;
const EPSILON = 1e-9;

describe("b2b 헤더 자리 계산", () => {
  it.each(WIDTHS)("%ipx: 알약 줄 오른쪽에 계정 영역 자리를 남긴다", (width) => {
    const rowEnd =
      remAt(NAV_LEFT, width) +
      MENU_GROUPS * remAt(PILL_W, width) +
      (MENU_GROUPS - 1) * remAt(PILL_GAP, width);
    const contentEnd = width / 16 - remAt(HEADER_PAD_X, width);

    expect(contentEnd - rowEnd).toBeGreaterThanOrEqual(ACCOUNT_SPACE - EPSILON);
  });

  it.each(WIDTHS)("%ipx: 로고와 알약 줄이 1rem 이상 떨어진다", (width) => {
    const logoEnd = remAt(HEADER_PAD_X, width) + LOGO_W;

    expect(remAt(NAV_LEFT, width) - logoEnd).toBeGreaterThanOrEqual(
      1 - EPSILON,
    );
  });

  it("1920px에서는 시안 값 그대로다", () => {
    expect(remAt(PILL_W, 1920)).toBeCloseTo(9.375);
    expect(remAt(PILL_GAP, 1920)).toBeCloseTo(3);
    expect(remAt(NAV_LEFT, 1920)).toBeCloseTo(25.625);
    expect(remAt(HEADER_PAD_X, 1920)).toBeCloseTo(7.5);
  });
});
