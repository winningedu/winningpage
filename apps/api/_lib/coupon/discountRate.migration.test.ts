// 비율 할인 쿠폰(coupons.discount_type, discount_rate, max_discount_amount) 마이그레이션 회귀 테스트.
// 판정 함수는 통째로 다시 쓰므로, 할인액을 fn_coupon_discount 한 곳에서 구하는지와 원래 조건이 살아 있는지를 문자열로 잠근다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);
const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_coupon_discount_rate.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

// 함수 정의 하나의 본문(CREATE 부터 $$; 까지). 오버로드는 인자 목록으로 가른다.
function functionBody(signatureStart: string): string {
  const start = sql.indexOf(
    `CREATE OR REPLACE FUNCTION "public".${signatureStart}`,
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", start));
}

const DISCOUNT_CALL =
  "public.fn_coupon_discount(c.discount_type, c.discount_amount, c.discount_rate, c.max_discount_amount, coalesce(p_subtotal, 0))";

test("coupons 에 혜택 종류, 할인 비율, 최대 할인 금액 칸과 범위 CHECK 를 더하고 기존 쿠폰은 금액 할인으로 둔다", () => {
  expect(sql).toMatch(
    /add column discount_type text not null default 'amount'/i,
  );
  expect(sql).toMatch(/add column discount_rate integer/i);
  expect(sql).toMatch(/add column max_discount_amount integer/i);
  expect(sql).toMatch(/alter column discount_amount drop not null/i);
  expect(sql).toMatch(
    /coupons_discount_type_check\s+check \(discount_type in \('amount', 'rate'\)\)/i,
  );
  const size = sql.slice(sql.indexOf("coupons_discount_size_check"));
  expect(size).toContain(
    "discount_type = 'amount' and discount_amount is not null and discount_rate is null and max_discount_amount is null",
  );
  expect(size).toContain(
    "discount_type = 'rate' and discount_amount is null and discount_rate is not null and discount_rate between 1 and 99",
  );
  expect(size).toContain(
    "(max_discount_amount is null or max_discount_amount >= 1)",
  );
});

test("fn_coupon_discount 는 비율 할인을 원 미만 버림 뒤 최대 할인 금액과 작은 쪽으로 구한다", () => {
  const start = sql.indexOf(
    "create or replace function public.fn_coupon_discount(",
  );
  expect(start).toBeGreaterThanOrEqual(0);
  const body = sql.slice(start, sql.indexOf("$$;", start));
  expect(body).toContain("when 'amount' then p_amount");
  expect(body).toContain(
    "when 'rate' then least(floor(p_base::numeric * p_rate / 100)::integer, p_max)",
  );
  expect(body).toMatch(/immutable/i);
});

const LISTING = [
  '"fn_usable_coupons"("p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid")',
  '"fn_usable_coupons"("p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id"',
  '"fn_coupon_by_code"("p_code" "text", "p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid")',
  '"fn_coupon_by_code"("p_code" "text", "p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id"',
];

test.each(LISTING)(
  "%s 는 주문 금액에 맞춘 할인액을 돌려주고 시작일, 만료 판정은 그대로 둔다",
  (signature) => {
    const body = functionBody(signature);
    expect(body).not.toBe("");
    expect(body).toContain(`${DISCOUNT_CALL} as amount`);
    expect(body).toContain("disc.amount as discount_amount,");
    expect(body).not.toMatch(/^\s*c\.discount_amount,/m);
    expect(body).toContain(
      "and (c.valid_from is null or c.valid_from <= v_today)",
    );
    expect(body).toContain("eff.until_date >= v_today");
  },
);

test("fn_respond_enrollment 는 주문의 판매가 합계로 할인액을 구하고 판매가 합계에 닿는 할인은 건너뛴다", () => {
  const body = functionBody('"fn_respond_enrollment"(');
  expect(body).not.toBe("");
  expect(body).toContain("v_subtotal := v_order.amount;");
  expect(body).toContain(
    "c.discount_type, c.discount_rate, c.max_discount_amount",
  );
  expect(body).toContain(
    "v_discount := public.fn_coupon_discount(v_coupon.discount_type, v_coupon.discount_amount, v_coupon.discount_rate, v_coupon.max_discount_amount, v_subtotal);",
  );
  expect(body).toMatch(/if v_discount <= 0 then\s+continue;/);
  expect(body).toContain(
    "v_cand_discounts := array_append(v_cand_discounts, v_discount);",
  );
  expect(body).toContain(
    "if v_coupon_discount + v_cand_discounts[v_i] >= v_subtotal then",
  );
  expect(body).toContain("payment_in_progress");
  expect(body).toContain("pg_advisory_xact_lock");
});
