import { describe, expect, test } from "vitest";
import { programCategoriesResponse } from "#shared/site/program-categories.js";

const row = {
  created_at: null,
  description: null,
  icon: null,
  icon_image_url: null,
  id: "1",
  is_active: true,
  is_premium: false,
  link: null,
  name: "카드",
  sort_order: 1,
  updated_at: null,
};

describe("programCategoriesResponse tenant_id", () => {
  test.each([
    ["없음(migration 전)", row],
    ["null(공통)", { ...row, tenant_id: null }],
    ["기관 id", { ...row, tenant_id: "t-a" }],
  ])("%s 이어도 파싱하고 값을 지킨다", (_name, input) => {
    expect(programCategoriesResponse.parse({ items: [input] })).toEqual({
      items: [input],
    });
  });
});
