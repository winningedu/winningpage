// 쿠폰 사용 시작일(coupons.valid_from) 마이그레이션 회귀 테스트.
// 판정 함수는 통째로 다시 쓰므로, 시작일 조건이 들어갔는지와 원래 만료 조건이 살아 있는지를 문자열로 잠근다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);
const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_coupon_valid_from.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

// 함수 정의 하나의 본문(CREATE 부터 $$; 까지). 오버로드는 인자 목록으로 가른다.
function functionBody(signatureStart: string): string {
  const start = sql.indexOf(
    `CREATE OR REPLACE FUNCTION "public".${signatureStart}`,
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", start));
}

test("coupons 에 date 시작일 컬럼과 시작일이 종료일보다 늦지 않다는 CHECK 를 더한다", () => {
  expect(sql).toMatch(
    /alter table public\.coupons\s+add column valid_from date;/i,
  );
  expect(sql).toMatch(
    /coupons_valid_period_check\s+check \(valid_from is null or valid_until is null or valid_from <= valid_until\)/i,
  );
});

const LISTING = [
  '"fn_usable_coupons"("p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid")',
  '"fn_usable_coupons"("p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id"',
  '"fn_coupon_by_code"("p_code" "text", "p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid")',
  '"fn_coupon_by_code"("p_code" "text", "p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id"',
];

test.each(LISTING)(
  "%s 는 시작일 전 쿠폰을 후보에서 빼고 만료 판정은 그대로 둔다",
  (signature) => {
    const body = functionBody(signature);
    expect(body).not.toBe("");
    expect(body).toContain(
      "and (c.valid_from is null or c.valid_from <= v_today)",
    );
    expect(body).toContain("eff.until_date >= v_today");
    expect(body).toContain("v_today := public.fn_local_date(now(), v_tz);");
  },
);

test("fn_respond_enrollment 는 시작일 전 쿠폰을 만료 쿠폰처럼 건너뛴다", () => {
  const body = functionBody('"fn_respond_enrollment"(');
  expect(body).toContain("c.valid_until, c.valid_from, c.is_active");
  expect(body).toMatch(
    /if v_coupon\.valid_from is not null\s+and v_coupon\.valid_from > public\.fn_local_date\(v_now, v_tz\) then\s+continue;/,
  );
  expect(body).toMatch(
    /if v_coupon\.valid_until is not null\s+and v_coupon\.valid_until < public\.fn_local_date\(v_now, v_tz\) then\s+continue;/,
  );
  expect(body).toContain("pg_advisory_xact_lock");
});
