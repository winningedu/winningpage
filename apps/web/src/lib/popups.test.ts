// @vitest-environment jsdom
// 본 사이트와 프리미엄 팝업이 함께 쓰는 노출 규칙.

import { beforeEach, describe, expect, test } from "vitest";
import { hidePopupToday, popupsForToday } from "@/lib/popups";

const popup = (id: string, image_url: string | null = `/${id}.png`) => ({
  id,
  image_url,
  mobile_image_url: null,
});
const idsFor = (today: string) =>
  popupsForToday(
    [popup("none", null), popup("a"), popup("b"), popup("c"), popup("d")],
    today,
  ).map((item) => item.id);

beforeEach(() => localStorage.clear());

describe("popupsForToday", () => {
  test("이미지가 있는 상위 3장에서 오늘 숨긴 것만 뺀다", () => {
    hidePopupToday("a");
    const today = Object.values<string>(
      JSON.parse(localStorage.getItem("hiddenPopupIds") ?? "{}"),
    )[0] as string;

    expect(idsFor(today)).toEqual(["b", "c"]);
    expect(idsFor("2000-01-01")).toEqual(["a", "b", "c"]);
  });
});
