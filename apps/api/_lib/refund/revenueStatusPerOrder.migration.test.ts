// admin_revenue_items 상태 말 주문 단위 계산 회귀 테스트(REV-01#12). DB 없이 문장 단위로 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function migration(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

// 최종 SELECT 의 칸 이름 순서(AS "칸" 을 앞에서부터).
function columnNames(sql: string): string[] {
  const start = sql.lastIndexOf(' SELECT "a"."order_item_id"');
  const end = sql.indexOf("FROM (", start);
  return [...sql.slice(start, end).matchAll(/ AS "([a-z_]+)"/g)].flatMap(
    (match) => match[1] ?? [],
  );
}

describe("admin_revenue_items 상태 말은 주문마다 한 번 계산한다", () => {
  const sql = migration("_revenue_view_status_word_per_order.sql");
  const previous = migration("_revenue_view_processing_manual_refund.sql");

  test("fn_order_status_words 는 문장에 한 번만 나오고 항목 줄마다 부르는 LATERAL 이 아니다", () => {
    expect(sql).not.toBe("");
    expect(sql.match(/fn_order_status_words"?\(/g)).toHaveLength(1);
    expect(sql).not.toMatch(
      /LATERAL "public"\."fn_order_status_words"\("a"\."order_id"\)/,
    );
  });

  test("항목 줄이 아니라 중복 없는 주문 목록에서 부르고 주문 번호로 붙인다", () => {
    expect(sql).toMatch(/SELECT DISTINCT "order_id"\s+FROM "item_amounts"/);
    expect(sql).toMatch(/"public"\."fn_order_status_words"\("d"\."order_id"\)/);
    expect(sql).toMatch(/"ow"\."order_id" = "a"\."order_id"/);
    expect(sql).toMatch(/"ow"\."status_word" AS "status_word"/);
    expect(sql).toMatch(/"ow"\."partial" AS "status_partial"/);
  });

  test("칸 목록과 순서는 직전 정의와 같다", () => {
    const names = columnNames(sql);
    expect(names.length).toBeGreaterThan(20);
    expect(names).toEqual(columnNames(previous));
  });

  test("뷰 옵션과 where 조건은 직전 정의와 같고 권한과 데이터 문장이 없다", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE VIEW "public"\."admin_revenue_items" WITH \("security_invoker"='on'\)/,
    );
    const where = (text: string) => text.slice(text.lastIndexOf("WHERE ("));
    expect(where(sql)).toBe(where(previous));
    expect(sql).not.toMatch(/^\s*(grant|revoke|insert|update|delete)\b/im);
  });
});
