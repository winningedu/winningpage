// 매출 상세 뷰(admin_revenue_items)의 상태 말 칸 마이그레이션 회귀 테스트(REV-01#12).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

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

// 함수 정의 하나(CREATE 부터 $; 까지).
function functionBody(sql: string, name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$;", sql.indexOf("$", start) + 2) + 3);
}

const sql = migration("_revenue_status_words.sql");

describe("admin_revenue_items 상태 말 칸", () => {
  test("직전 정의의 칸 뒤 맨 끝에 새 칸을 붙인다", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE VIEW "public"\."admin_revenue_items" WITH \("security_invoker"='on'\)/,
    );
    const columns = [
      '"manual_refund_available"',
      '"order_refunded_amount"',
      '"has_open_request"',
      '"open_refund_request_id"',
      '"has_ledger_row"',
      '"has_cash_pending"',
      '"has_live_pass"',
      '"all_passes_revoked"',
      '"max_refund_amount"',
    ];
    const positions = columns.map((column) => sql.indexOf(` AS ${column}`));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test("환불한 금액은 처리완료 신청과 처리완료 수동처리만 센다(현금처리중은 환불로 세지 않는다)", () => {
    const start = sql.indexOf("LEFT JOIN LATERAL ( SELECT ((COALESCE");
    const end = sql.indexOf('::integer AS "order_refunded_amount"');
    expect(start).toBeGreaterThan(0);
    const block = sql.slice(start, end);
    expect(block).toMatch(
      /"public"\."refund_requests"[^;]*'completed'::"text"/,
    );
    expect(block).toMatch(/"public"\."manual_refunds"[^;]*'completed'::"text"/);
    expect(block).not.toContain("cash_pending");
  });

  test("대장 줄과 현금처리중은 두 원천에서 처리완료, 현금처리중을 본다", () => {
    expect(sql).toMatch(
      /has_ledger_row[\s\S]*'completed'::"text", 'cash_pending'::"text"/,
    );
    expect(sql).toMatch(/has_cash_pending/);
  });

  test("열린 신청 정의는 한 함수에 두고 수동처리 가능 여부와 뷰가 같이 쓴다", () => {
    const helper = functionBody(sql, "fn_order_has_open_refund_request");
    expect(helper).toContain(
      "'requested', 'reviewing', 'approved', 'processing', 'cash_pending'",
    );
    expect(helper).toContain("approval_status <> 'rejected'");
    expect(functionBody(sql, "fn_manual_refund_available")).toContain(
      "fn_order_has_open_refund_request(o.id)",
    );
    expect(sql).toContain(
      '"public"."fn_order_has_open_refund_request"("a"."order_id")',
    );
  });

  test("이용권이 남은 항목의 정의는 한 함수에 두고 환불 창 컨텍스트와 뷰가 같이 쓴다", () => {
    expect(functionBody(sql, "fn_order_item_live")).toContain(
      "granted_sessions",
    );
    expect(functionBody(sql, "fn_manual_refund_context")).toContain(
      "public.fn_order_item_live(oi.id)",
    );
    expect(functionBody(sql, "fn_order_has_live_pass")).toContain(
      "fn_order_item_live(",
    );
  });

  test("승인하기가 여는 신청은 학부모 승인이 끝나 관리자가 처리할 수 있는 열린 신청이다", () => {
    const helper = functionBody(sql, "fn_order_processable_refund_request");
    expect(helper).toContain("approval_status = 'approved'");
    expect(helper).toContain("'approved', 'processing', 'cash_pending'");
  });

  test("새 함수는 서버 키로만 부르고 데이터 문장이 없다", () => {
    for (const name of [
      "fn_order_has_open_refund_request",
      "fn_order_processable_refund_request",
      "fn_order_item_live",
      "fn_order_has_live_pass",
      "fn_order_all_passes_revoked",
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `revoke all on function public\\.${name}\\([a-z]+\\) from public, anon, authenticated;`,
        ),
      );
    }
    expect(sql).not.toMatch(/^\s*(insert|update|delete)\b/im);
  });
});
