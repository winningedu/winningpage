// 일일 정산과 월별 정산 메뉴 등록(REV-06, REV-07). 라우트 키, custom 설정, 사이드바 항목과 배지를 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ADMIN_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";
import { revenueConfigs } from "@/pages/admin/configs/revenue";

const ADMIN_SRC = fs.readFileSync(
  path.resolve(import.meta.dirname, "../../Admin.tsx"),
  "utf8",
);

describe("정산 메뉴 등록", () => {
  test.each([
    ["dailySettlement", "일일 정산"],
    ["monthlySettlement", "월별 정산"],
  ])("%s 는 라우트 키, custom 설정, 사이드바 항목이 있다", (key, title) => {
    expect(ADMIN_SECTION_KEYS).toContain(key);
    expect(revenueConfigs[key]).toMatchObject({
      title,
      custom: true,
      customComponentKey: key,
    });
    expect(ADMIN_SRC).toContain(`{ key: "${key}", label: "${title}" }`);
  });

  test("일일 정산 메뉴에만 미마감 배지를 단다", () => {
    expect(ADMIN_SRC).toMatch(
      /item\.key === "dailySettlement" && \(\s*<SettlementMenuBadge \/>/,
    );
  });
});
