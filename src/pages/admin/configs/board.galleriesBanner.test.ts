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
  defaults: Record<string, unknown>;
  formToPayload: (form: Record<string, unknown>) => Record<string, unknown>;
}

const galleries = boardConfigs.galleries as unknown as GalleriesConfig;

describe("galleries 썸네일과 배너", () => {
  it.each(["columns", "fields"] as const)(
    "%s 의 image_urls 라벨은 썸네일이다",
    (part) => {
      const item = galleries[part].find((i) => i.key === "image_urls");
      expect(item?.label).toBe("썸네일");
    },
  );

  it("썸네일은 4:3 비율만 검사한다", () => {
    expect(galleries.fields.find((f) => f.key === "image_urls")).toMatchObject({
      imageSpec: { width: 4, height: 3, aspectOnly: true },
    });
  });

  it("썸네일 바로 뒤에 지울 수 있는 5:2 배너 필드가 있다", () => {
    const index = galleries.fields.findIndex((f) => f.key === "image_urls");
    expect(galleries.fields[index + 1]).toEqual({
      key: "banner_image_url",
      label: "배너",
      type: "image",
      hideUrlInput: true,
      removable: true,
      imageSpec: { width: 5, height: 2, aspectOnly: true },
    });
    expect(galleries.columns.map((c) => c.key)).not.toContain(
      "banner_image_url",
    );
    expect(galleries.defaults.banner_image_url).toBe("");
  });

  it("안내 문구가 배너는 선택 항목이고 없으면 이미지가 안 나온다고 알려 준다", () => {
    expect(galleries.guideText).toContain(
      "배너(게시물 상단): 선택 항목 / 2200px × 880px / 비율 5:2",
    );
    expect(galleries.guideText).toContain(
      "올리지 않으면 게시물 상단에 이미지가 나오지 않습니다",
    );
  });

  it("안내 문구가 썸네일은 비율이 다를 때만 잘린다고 알려 준다", () => {
    expect(galleries.guideText).toContain(
      "썸네일(목록): 1200px × 900px / 비율 4:3 / 비율이 다르면 가운데를 기준으로 잘려 보입니다.",
    );
    expect(galleries.guideText).not.toContain("위아래가 조금 잘려");
  });

  it.each([
    ["", null],
    ["  ", null],
    ["https://example.com/b.jpg", "https://example.com/b.jpg"],
  ])("저장할 때 배너 주소 %j 는 %j 이 된다", (input, expected) => {
    expect(
      galleries.formToPayload({ banner_image_url: input }).banner_image_url,
    ).toBe(expected);
  });
});
