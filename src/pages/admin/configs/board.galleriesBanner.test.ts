import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { features: { columnVideo: false } },
}));

import { boardConfigs } from "@/pages/admin/configs/board";

interface LabeledItem {
  key: string;
  label: string;
}

interface GalleriesConfig {
  guideText: string;
  columns: LabeledItem[];
  fields: LabeledItem[];
}

const galleries = boardConfigs.galleries as unknown as GalleriesConfig;

describe("galleries 배너(썸네일) 문구", () => {
  it.each(["columns", "fields"] as const)(
    "%s 의 이미지 라벨은 배너(썸네일)이다",
    (part) => {
      const item = galleries[part].find((i) => i.key === "image_urls");
      expect(item?.label).toBe("배너(썸네일)");
    },
  );

  it("안내 문구가 게시물 배너는 자르지 않고 전체를 보인다고 알려 준다", () => {
    expect(galleries.guideText).toContain(
      "게시물 배너는 자르지 않고 이미지 전체를 보여 줍니다",
    );
    expect(galleries.guideText).not.toContain("게시물 배너는 5:2");
  });
});
