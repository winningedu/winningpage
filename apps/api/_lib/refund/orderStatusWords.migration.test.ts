// 주문 상태 말 함수(fn_order_status_words) 마이그레이션 회귀 테스트(REV-01#12, REV-01-2#5).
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

describe("admin_revenue_items 상태 말과 수동처리 환불 금액", () => {
  const sql = migration("_revenue_view_status_word.sql");

  test("직전 정의의 칸 뒤 맨 끝에 상태 말 칸을 붙인다", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE VIEW "public"\."admin_revenue_items" WITH \("security_invoker"='on'\)/,
    );
    const columns = [
      '"max_refund_amount"',
      '"status_word"',
      '"status_partial"',
    ];
    const positions = columns.map((column) => sql.indexOf(` AS ${column}`));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test("상태 말은 뷰가 따로 정하지 않고 fn_order_status_words 에서 읽는다", () => {
    expect(sql).toContain('"public"."fn_order_status_words"("a"."order_id")');
    expect(sql).toMatch(/"sw"\."status_word" AS "status_word"/);
    expect(sql).toMatch(/"sw"\."partial" AS "status_partial"/);
  });

  test("수동처리 처리완료 합계는 주문의 가장 작은 항목 줄에 한 번만 싣는다", () => {
    expect(sql).toContain(
      'min("oi"."id") OVER (PARTITION BY "oi"."order_id") AS "first_order_item_id"',
    );
    const start = sql.indexOf("LEFT JOIN LATERAL ( SELECT (COALESCE((");
    const end = sql.indexOf('AS "refunded_amount") "refund" ON (true)');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const block = sql.slice(start, end);
    expect(block).toContain('"a"."order_item_id" = "a"."first_order_item_id"');
    expect(block).toMatch(/"public"\."manual_refunds"[^;]*'completed'::"text"/);
    expect(block).not.toContain("cash_pending");
  });

  test("권한 문장과 데이터 문장이 없다", () => {
    expect(sql).not.toMatch(/^\s*(grant|revoke|insert|update|delete)\b/im);
  });
});

describe("fn_my_order_status", () => {
  const sql = migration("_my_order_status.sql");
  const body = functionBody(sql, "fn_my_order_status");

  test("주문 번호 목록을 받아 주문별 상태 말, 환불한 금액, 최대 환불 금액을 돌려준다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(
      /fn_my_order_status\(p_order_ids text\[\]\) returns table \(order_id text, status_word text, refunded_amount integer, max_refund_amount integer\)/,
    );
    expect(body).toContain("fn_order_status_words(o.id)");
    expect(body).toContain("fn_order_completed_refund_amount(o.id)");
    expect(body).toContain("fn_refund_max_amount(o.id)");
  });

  test("보는 사람이 결제자, 학생, 학부모인 주문만 돌려준다", () => {
    expect(body).toContain("o.id = any(p_order_ids)");
    expect(body).toMatch(
      /o\.user_id = auth\.uid\(\)[\s\S]*o\.student_profile_id = auth\.uid\(\)[\s\S]*o\.parent_profile_id = auth\.uid\(\)/,
    );
    expect(body).toContain(
      "o.status in ('pending', 'paid', 'waiting_deposit', 'canceled', 'refunded')",
    );
  });

  test("마이페이지는 띄어 쓴 말을 쓰고 일부 환불은 말로 돌려준다", () => {
    for (const word of [
      "결제 완료",
      "환불 완료",
      "일부 환불",
      "입금 기한 만료",
      "결제 취소",
      "환불 대기",
    ]) {
      expect(body).toContain(`'${word}'`);
    }
  });

  test("로그인한 사용자만 부르고 anon 은 막는다", () => {
    expect(sql).toMatch(
      /^revoke all on function public\.fn_my_order_status\(text\[\]\) from public, anon, authenticated;$/m,
    );
    expect(sql).toMatch(
      /^grant execute on function public\.fn_my_order_status\(text\[\]\) to authenticated;$/m,
    );
    expect(sql).not.toMatch(/^\s*(insert|update|delete)\b/im);
  });
});

describe("처리 중 수동처리 다시 시도와 실패로 닫기", () => {
  const sql = migration("_manual_refund_resume_close.sql");
  const EDIT_GUARD =
    /if not public\.fn_admin_can\('refundRequests', 'edit'\) then\s+raise exception 'not_authorized' using errcode = '42501';/;

  test("처리 중 줄이 마지막으로 받은 결제사 답을 담는 칸을 더한다", () => {
    expect(sql).toMatch(
      /alter table public\.manual_refunds add column last_toss_reply jsonb;/,
    );
  });

  test("결제사 답 기록은 처리 중 줄에만 하고 환불 처리 권한(edit)을 본다", () => {
    const body = functionBody(sql, "fn_manual_refund_record_reply");
    expect(body).toMatch(
      /fn_manual_refund_record_reply\(p_window_key text, p_reply jsonb\) returns public\.manual_refunds/,
    );
    expect(body).toMatch(EDIT_GUARD);
    expect(body).toContain(
      "pg_advisory_xact_lock(hashtextextended(v_order_id, 100))",
    );
    expect(body).toContain("set last_toss_reply = p_reply");
    expect(body).toContain("using errcode = 'WC154'");
  });

  test("다시 시도는 저장된 처리 중 줄을 그대로 돌려주고 환불 처리 권한(edit)을 본다", () => {
    const body = functionBody(sql, "fn_manual_refund_resume");
    expect(body).toMatch(
      /fn_manual_refund_resume\(p_window_key text\) returns public\.manual_refunds/,
    );
    expect(body).toMatch(EDIT_GUARD);
    expect(body).toContain("using errcode = 'WC153'");
    expect(body).toMatch(/v_row\.status <> 'processing'[\s\S]*'WC154'/);
    expect(body).toContain("return v_row;");
  });

  test("조회로 확인한 뒤 실패로 닫기는 처리 중 줄만 닫고 결제사가 처리 중이라고 답한 줄은 닫지 않는다", () => {
    const body = functionBody(sql, "fn_manual_refund_fail_after_lookup");
    expect(body).toMatch(
      /fn_manual_refund_fail_after_lookup\(p_window_key text\) returns public\.manual_refunds/,
    );
    expect(body).toMatch(EDIT_GUARD);
    expect(body).toContain(
      "pg_advisory_xact_lock(hashtextextended(v_order_id, 100))",
    );
    expect(body).toContain("set status = 'failed'");
    expect(body).toMatch(
      /last_toss_reply ->> 'code'\) in \('IDEMPOTENT_REQUEST_PROCESSING', 'ALREADY_PROCESSING_REQUEST', 'ALREADY_REFUNDING_PAYMENT', 'PROVIDER_ERROR'\)[\s\S]*errcode = 'WC158'/,
    );
  });

  test("세 함수는 로그인한 관리자가 부르고 anon 은 막는다", () => {
    for (const signature of [
      "fn_manual_refund_record_reply(text, jsonb)",
      "fn_manual_refund_resume(text)",
      "fn_manual_refund_fail_after_lookup(text)",
    ]) {
      const escaped = signature.replace(/[().]/g, "\\$&");
      expect(sql).toMatch(
        new RegExp(
          `^revoke all on function public\\.${escaped} from public;$`,
          "m",
        ),
      );
      expect(sql).toMatch(
        new RegExp(
          `^revoke all on function public\\.${escaped} from anon;$`,
          "m",
        ),
      );
      expect(sql).toMatch(
        new RegExp(
          `^grant execute on function public\\.${escaped} to authenticated;$`,
          "m",
        ),
      );
    }
    expect(sql).not.toMatch(/^\s*(insert|delete)\b/im);
  });
});

describe("admin_revenue_items 처리 중 수동처리 칸", () => {
  const sql = migration("_revenue_view_processing_manual_refund.sql");

  test("직전 정의의 칸 뒤 맨 끝에 처리 중 칸을 붙인다", () => {
    expect(sql).toMatch(
      /CREATE OR REPLACE VIEW "public"\."admin_revenue_items" WITH \("security_invoker"='on'\)/,
    );
    const columns = [
      '"status_partial"',
      '"has_processing_manual_refund"',
      '"processing_manual_refund_window_key"',
    ];
    const positions = columns.map((column) => sql.indexOf(` AS ${column}`));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test("처리 중 줄은 주문마다 하나이고 그 줄의 창 키를 싣는다", () => {
    expect(sql).toMatch(
      /"public"\."manual_refunds" "pm"[\s\S]*"pm"\."status" = 'processing'::"text"/,
    );
    expect(sql).toMatch(
      /"pr"\."window_key" AS "processing_manual_refund_window_key"/,
    );
    expect(sql).toMatch(
      /\("pr"\."window_key" IS NOT NULL\) AS "has_processing_manual_refund"/,
    );
  });

  test("앞선 칸과 권한, 데이터 문장은 건드리지 않는다", () => {
    expect(sql).toContain('"sw"."partial" AS "status_partial"');
    expect(sql).not.toMatch(/^\s*(grant|revoke|insert|update|delete)\b/im);
  });
});

describe("상태 말의 열린 신청에서 현금처리중 제외", () => {
  const sql = migration("_order_status_words_cash_pending.sql");
  const open = functionBody(sql, "fn_order_status_open_refund_request");
  const words = functionBody(sql, "fn_order_status_words");

  test("결제 뒤 주문의 현금처리중 신청은 열린 신청이 아니다(결제완료에 둔다)", () => {
    expect(open).not.toBe("");
    expect(open).toMatch(
      /r\.status in \('requested', 'reviewing', 'approved', 'processing'\)/,
    );
    expect(open).toMatch(/r\.approval_status <> 'rejected'/);
  });

  test("취소 또는 실패한 주문의 현금처리중 신청만 열린 신청으로 센다(환불대기)", () => {
    expect(open).toMatch(
      /r\.status = 'cash_pending'[\s\S]*o\.status in \('canceled', 'failed'\)/,
    );
  });

  test("상태 말 함수는 새 열린 신청 함수를 부르고 나머지 순서는 그대로다", () => {
    expect(words).toContain("fn_order_status_open_refund_request(o.id)");
    expect(words).not.toContain("fn_order_has_open_refund_request");
    expect(words).toContain("fn_order_virtual_account_expired(o.id)");
    expect(words).toContain("'결제취소'");
  });

  test("수동처리 가능 여부가 쓰는 fn_order_has_open_refund_request 는 건드리지 않고 권한을 닫는다", () => {
    expect(sql).not.toMatch(
      /create or replace function public\.fn_order_has_open_refund_request/i,
    );
    expect(sql).toMatch(
      /^revoke all on function public\.fn_order_status_open_refund_request\(text\) from public, anon, authenticated;$/m,
    );
    expect(sql).not.toMatch(/^\s*(insert|update|delete)\b/im);
  });
});
