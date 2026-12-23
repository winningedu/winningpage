// 상품 노출 기간(products.display_starts_on, display_ends_on) 마이그레이션 회귀 테스트(PRD-02#7).

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);
const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_product_display_period.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

test("products 에 date 시작 일자와 마감 일자 컬럼을 더한다", () => {
  expect(sql).toMatch(/add column display_starts_on date,/i);
  expect(sql).toMatch(/add column display_ends_on date;/i);
});

test("두 일자는 함께 비우거나 함께 넣고 시작이 마감보다 늦지 않다", () => {
  expect(sql).toMatch(
    /products_display_period_check\s+check \(\s*\(display_starts_on is null\) = \(display_ends_on is null\)\s+and \(display_starts_on is null or display_starts_on <= display_ends_on\)\s*\)/i,
  );
});
