// orders.payer_notice_state 마이그레이션 회귀 테스트(REV-02#1.16). 결제자에게 자동 취소 안내를 못 보낸 상태를 주문에 남긴다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);
const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_orders_payer_notice_state.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

test("orders 에 payer_notice_state 열을 sent, failed, no_phone 로 제한해 더한다", () => {
  expect(sql).toMatch(/alter table\s+"?public"?\."?orders"?/i);
  expect(sql).toMatch(/add column\s+"?payer_notice_state"?\s+text/i);
  expect(sql).toMatch(/'sent'/);
  expect(sql).toMatch(/'failed'/);
  expect(sql).toMatch(/'no_phone'/);
});

test("데이터 문장과 시간대 문자열이 없다", () => {
  expect(sql).not.toMatch(/\b(insert|update|delete)\b/i);
});

test("파일 시각이 직전 마이그레이션(20261215032912)보다 늦다", () => {
  expect(file && Number(file.slice(0, 14))).toBeGreaterThan(20261215032912);
});
