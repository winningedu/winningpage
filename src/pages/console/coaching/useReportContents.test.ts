// 목차의 현재 위치 고르기와 제목 거르기. jsdom 은 배치가 없어 위치는 숫자로 넘기고, 제목은 만든 DOM 으로 본다.

import { describe, expect, it } from "vitest";
import { pickActiveIndex } from "./useReportContents";

describe("pickActiveIndex", () => {
  const base = { scrollerTop: 100, scrollerBottom: 700, line: 96 };

  it("맨 위에서 열면 첫 항목이 현재 위치다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [160, 400, 900, 1500],
        atBottom: false,
      }),
    ).toBe(0);
  });

  it("첫 제목이 줄 아래에 있어도 첫 항목이 현재 위치다", () => {
    expect(
      pickActiveIndex({ ...base, tops: [500, 900], atBottom: false }),
    ).toBe(0);
  });

  it("줄을 지난 제목 가운데 마지막이 현재 위치다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [-300, 40, 190, 600],
        atBottom: false,
      }),
    ).toBe(2);
  });

  it("끝까지 내렸으면 보이는 마지막 제목이 이긴다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [-300, 40, 400, 650, 900],
        atBottom: true,
      }),
    ).toBe(3);
  });
});
