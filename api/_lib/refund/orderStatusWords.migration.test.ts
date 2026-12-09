// 주문 상태 말 함수(fn_order_status_words) 마이그레이션 회귀 테스트(REV-01#12, REV-01-2#5).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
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

describe("fn_order_status_words", () => {
  const sql = migration("_order_status_words_function.sql");
  const body = functionBody(sql, "fn_order_status_words");

  test("주문 하나의 상태 말과 일부 환불 여부를 돌려준다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(
      /fn_order_status_words\(p_order_id text\) returns table \(status_word text, partial boolean\)/,
    );
  });

  test("환불완료는 이용권을 모두 거뒀거나 남은 이용권이 없고 처리완료만 센 남은 금액이 0이고 대장 줄이 있을 때만이다", () => {
    expect(body).toContain("fn_order_all_passes_revoked(o.id)");
    expect(body).toContain("not public.fn_order_has_live_pass(o.id)");
    expect(body).toContain("fn_order_completed_refund_amount(o.id)");
    expect(body).toMatch(
      /o\.amount - public\.fn_order_completed_refund_amount\(o\.id\) <= 0/,
    );
    expect(body).not.toContain("fn_refund_max_amount");
    expect(body).toMatch(/'completed', 'cash_pending'/);
  });

  test("완료 합계는 처리완료 환불 신청과 처리완료 수동처리 둘이고 현금처리중은 세지 않는다", () => {
    const sum = functionBody(sql, "fn_order_completed_refund_amount");
    expect(sum).toMatch(/refund_requests[\s\S]*status = 'completed'/);
    expect(sum).toMatch(/manual_refunds[\s\S]*status = 'completed'/);
    expect(sum).not.toContain("cash_pending");
  });

  test("열린 신청이 있으면 환불대기이고 수동처리 현금처리중만으로는 결제완료에 둔다", () => {
    expect(body).toContain("fn_order_has_open_refund_request(o.id)");
    expect(body).toContain("'환불대기'");
    expect(body).toContain("'결제완료'");
  });

  test("결제 뒤 취소된 주문은 완료 대장 줄이 있으면 환불완료, 없으면 결제취소", () => {
    expect(body).toMatch(/o\.status in \('canceled', 'failed'\)/);
    expect(body).toContain("'결제취소'");
    expect(body).toContain("fn_order_completed_refund_amount(o.id) > 0");
  });

  test("결제사 원본 상태가 EXPIRED 이거나 입금 대기 가상계좌의 입금기한이 지났으면 입금기한만료", () => {
    const expired = functionBody(sql, "fn_order_virtual_account_expired");
    expect(expired).toContain("raw ->> 'status') = 'EXPIRED'");
    expect(expired).toContain("'waiting_deposit'");
    expect(expired).toContain(
      "virtualAccount' ->> 'dueDate')::timestamptz < now()",
    );
    expect(body).toContain("fn_order_virtual_account_expired(o.id)");
    expect(body).toContain("'입금기한만료'");
  });

  test("일부 환불은 처리완료 환불이 있는 결제완료다", () => {
    expect(body).toMatch(/partial/);
    expect(body).toContain("fn_order_completed_refund_amount(o.id) > 0");
  });

  test("새 함수는 서버 키로만 부르고 데이터 문장이 없다", () => {
    for (const name of [
      "fn_order_status_words",
      "fn_order_completed_refund_amount",
      "fn_order_virtual_account_expired",
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `revoke all on function public\\.${name}\\(text\\) from public, anon, authenticated;`,
        ),
      );
    }
    expect(sql).not.toMatch(/^\s*(insert|update|delete)\b/im);
  });
});

describe("상태 말 함수를 부르는 환불 완료 처리", () => {
  const sql = migration("_order_status_words_callers.sql");

  test("fn_complete_refund 는 상태 말이 환불완료일 때만 주문을 환불로 닫고 권한 확인을 그대로 둔다", () => {
    const body = functionBody(sql, "fn_complete_refund");
    expect(body).not.toBe("");
    expect(body).toMatch(
      /if not public\.fn_admin_can\('refundRequests', 'edit'\) then/,
    );
    expect(body).toMatch(
      /fn_order_status_words\(v_row\.order_id\)[\s\S]*= '환불완료'[\s\S]*set status = 'refunded'/,
    );
    expect(body).not.toMatch(
      /program_access_grants g\s+where g\.order_id = v_row\.order_id and g\.revoked_at is null/,
    );
  });

  test("fn_manual_refund_apply_completion 도 같은 함수로 주문을 환불로 닫고 거둔 뒤에 본다", () => {
    const body = functionBody(sql, "fn_manual_refund_apply_completion");
    expect(body).toMatch(
      /fn_revoke_program_access_for_order[\s\S]*fn_order_status_words\(p_order_id\)[\s\S]*= '환불완료'[\s\S]*set status = 'refunded'/,
    );
    expect(body).not.toMatch(
      /not exists \(\s+select 1\s+from public\.program_access_grants/,
    );
  });

  test("시그니처가 같아 권한 부여는 그대로 두고 데이터 문장이 없다", () => {
    expect(sql).not.toMatch(/^\s*(grant|revoke)\b/im);
    expect(sql).not.toMatch(/^\s*(insert|delete)\b/im);
  });
});
