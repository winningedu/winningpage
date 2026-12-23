// REV-01#13.9 admin_revenue_items 뷰에 결제자 번호 열을 더하는 마이그레이션. DB 없이 문장으로 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function viewStatement(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
  const start = sql.indexOf(
    'CREATE OR REPLACE VIEW "public"."admin_revenue_items"',
  );
  return start < 0 ? "" : sql.slice(start, sql.indexOf(";", start) + 1);
}

describe("admin_revenue_items 결제자 번호", () => {
  const previous = viewStatement("_test_payment_sandbox.sql");
  const next = viewStatement("_revenue_view_payer_phone.sql");

  // CREATE OR REPLACE VIEW 는 열을 끝에만 더할 수 있다. 그 밖의 정의가 직전과 같아야 한다.
  test("직전 정의의 마지막 열 뒤에 payer_phone 만 더하고 나머지는 같다", () => {
    const lastColumn =
      '"pr"."window_key" AS "processing_manual_refund_window_key"';
    expect(previous).toContain(lastColumn);
    expect(next).toBe(
      previous.replace(
        lastColumn,
        `${lastColumn},\n    "payer"."phone" AS "payer_phone"`,
      ),
    );
    expect(next).toContain(`WITH ("security_invoker"='on')`);
  });
});
