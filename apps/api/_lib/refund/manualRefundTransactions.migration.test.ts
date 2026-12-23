// 수동처리 환불 거래 함수(예약, 확정, 실패, 현금 완료) 마이그레이션 회귀 테스트.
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

// 함수 정의 하나(CREATE 부터 $$; 까지).
function functionBody(sql: string, name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("$$", start) + 2) + 3);
}

describe("fn_manual_refund_reserve 의 뼈대", () => {
  const sql = migration("_manual_refund_reserve.sql");
  const body = functionBody(sql, "fn_manual_refund_reserve");

  test("manual_refunds 를 돌려주고 관리자 확인이 맨 앞이다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(/returns public\.manual_refunds/i);
    expect(body).toMatch(/security definer/i);
    expect(body).toContain("set search_path to 'public', 'pg_temp'");
    const auth = body.indexOf("public.is_admin()");
    expect(auth).toBeGreaterThan(0);
    expect(auth).toBeLessThan(body.indexOf("pg_advisory_xact_lock"));
    expect(body).toContain("errcode = '42501'");
  });

  test("주문 잠금 다음에 주문 행을 잠그고 그 아래에서 판정한다", () => {
    const advisory = body.indexOf(
      "pg_advisory_xact_lock(hashtextextended(p_order_id, 100))",
    );
    const orderRow = body.indexOf(
      "from public.orders where id = p_order_id for update",
    );
    const replay = body.indexOf("where window_key = p_window_key");
    expect(advisory).toBeGreaterThan(0);
    expect(orderRow).toBeGreaterThan(advisory);
    expect(replay).toBeGreaterThan(orderRow);
  });

  test("같은 창 키에 같은 지문이면 그 줄을 그대로 돌려주고 다르면 창을 다시 열라고 한다", () => {
    expect(body).toContain("request_fingerprint = p_fingerprint");
    expect(body).toContain("창을 다시 열어 주세요.");
    expect(body).toContain("errcode = 'WC141'");
  });

  const latest = functionBody(
    migration("_manual_refund_reserve_codes.sql"),
    "fn_manual_refund_reserve",
  );

  test("결제가 끝나지 않은 주문과 결제 뒤 취소한 주문을 따로 막는다", () => {
    expect(latest).toContain(
      "결제가 끝나지 않은 주문입니다. 창을 다시 열어 주세요.",
    );
    expect(latest).toContain("errcode = 'WC164'");
    expect(latest).toContain("매출취소된 주문입니다. 창을 다시 열어 주세요.");
    expect(latest).toContain("errcode = 'WC142'");
  });

  test("열린 환불 신청과 처리 중인 수동처리 예약이 있으면 막는다", () => {
    expect(body).toContain(
      "r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')",
    );
    expect(body).toContain("r.approval_status <> 'rejected'");
    expect(body).toContain("m.status = 'processing'");
    expect(body).toContain(
      "이 주문에 처리 중인 환불 신청이 있습니다. 환불 신청 내역에서 처리해 주세요.",
    );
    expect(body).toContain("errcode = 'WC143'");
    expect(latest).toContain("errcode = 'WC163'");
  });

  test("금액은 1원 이상이고 최대 환불 금액을 넘지 못한다", () => {
    expect(body).toContain("p_amount < 1");
    expect(body).toContain("errcode = 'WC145'");
    expect(body).toContain(
      "p_amount > public.fn_refund_max_amount(p_order_id)",
    );
    expect(body).toContain(
      "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    );
    expect(body).toContain("errcode = 'WC144'");
  });
});

describe("fn_manual_refund_reserve 의 검증과 입력", () => {
  const sql = migration("_manual_refund_reserve.sql");
  const body = functionBody(sql, "fn_manual_refund_reserve");

  test("시간대는 결제한 회원 프로필에서 읽고 없으면 기본값 없이 막는다", () => {
    expect(body).toContain("from public.profiles p");
    expect(body).toContain("where p.id = v_order.user_id");
    expect(body).toContain("v_tz is null");
    expect(body).toContain(
      "결제한 회원의 시간대가 없어 수동처리할 수 없습니다.",
    );
    expect(body).toContain("errcode = 'WC146'");
    expect(body).not.toMatch(/Asia\/|KST|[+-]09:00/);
  });

  test("요청일은 결제한 회원의 오늘 이하, 결제일 이상이다", () => {
    expect(body).toContain("public.fn_local_date(now(), v_tz)");
    expect(body).toContain("public.fn_local_date(v_order.paid_at, v_tz)");
    expect(body).toContain("p_request_date > ");
    expect(body).toContain("p_request_date < ");
    expect(body).toContain(
      "오늘보다 뒤의 날이거나 결제일보다 앞선 날은 요청일로 받을 수 없습니다.",
    );
    expect(body).toContain("errcode = 'WC147'");
  });

  test("사유는 앞뒤 공백을 뗀 1자 이상 200자 이하다", () => {
    expect(body).toContain("btrim(p_reason)");
    expect(body).toContain("char_length(v_reason) not between 1 and 200");
    expect(body).toContain("errcode = 'WC148'");
  });

  test("종류와 방법은 허용된 값만 받는다", () => {
    expect(body).toContain(
      "p_kind not in ('general', 'legal_guardian_cancel')",
    );
    expect(body).toContain("p_method not in ('카드취소', '계좌이체')");
    expect(body).toContain("errcode = 'WC149'");
  });

  test("이용권이 남은 항목이 있으면 항목을 하나 이상 골라야 하고 모두 이 주문 것이어야 한다", () => {
    expect(body).toContain("fn_manual_refund_context(p_order_id)");
    expect(body).toContain("환불할 항목을 하나 이상 골라 주세요.");
    expect(body).toContain("errcode = 'WC150'");
    expect(body).toContain("from public.order_items oi");
    expect(body).toContain("oi.order_id = p_order_id");
  });

  test("법정대리인 취소는 이용권이 남은 항목을 모두 골라야 하고 금액은 최대 이하면 된다", () => {
    expect(body).toContain(
      "p_kind = 'legal_guardian_cancel' and v_ids is distinct from v_live",
    );
    expect(body).not.toMatch(
      /p_amount\s*(<>|!=)\s*public\.fn_refund_max_amount/,
    );
  });

  test("가상계좌 카드취소는 은행, 계좌, 예금주가 모두 있어야 한다", () => {
    expect(body).toContain("v_order.raw -> 'virtualAccount'");
    expect(body).toContain("errcode = 'WC151'");
    for (const arg of [
      "p_refund_bank",
      "p_refund_account",
      "p_refund_holder",
    ]) {
      expect(body).toContain(`nullif(btrim(${arg}), '')`);
    }
  });

  test("학생이 결제한 주문의 학부모 명의 계좌는 카드취소를 거절하고 현금으로만 받는다", () => {
    expect(body).toContain("v_order.approval_method = 'consent_only'");
    expect(body).toContain("r.account_parent_named");
    expect(body).toMatch(
      /p_method = '카드취소'[\s\S]*?v_parent_named[\s\S]*?errcode = 'WC152'/,
    );
  });

  test("카드는 processing, 현금은 cash_pending 과 시각을 넣고 처리자를 남긴다", () => {
    expect(body).toContain("insert into public.manual_refunds");
    expect(body).toContain(
      "case when p_method = '카드취소' then 'processing' else 'cash_pending' end",
    );
    expect(body).toContain(
      "case when p_method = '카드취소' then null else now() end",
    );
    expect(body).toContain("auth.uid()");
    expect(body).toContain("v_order.user_id");
    expect(body).toContain("p_window_key");
    expect(body).toContain("p_fingerprint");
    expect(body).toContain("returning * into v_existing");
  });

  test("서버 토큰으로 실행하되 공개와 익명 실행은 막고 한 문장씩 적는다", () => {
    const signature =
      "public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text)";
    expect(sql).toContain(`revoke all on function ${signature} from public;`);
    expect(sql).toContain(`revoke all on function ${signature} from anon;`);
    expect(sql).toContain(
      `grant execute on function ${signature} to authenticated;`,
    );
  });
});

describe("fn_manual_refund_finalize", () => {
  const sql = migration("_manual_refund_finalize.sql");
  const body = functionBody(sql, "fn_manual_refund_finalize");
  const apply = functionBody(sql, "fn_manual_refund_apply_completion");

  test("관리자 확인 뒤 주문 잠금 아래에서 창 키의 줄을 잠근다", () => {
    expect(body).toMatch(/returns public\.manual_refunds/i);
    expect(body).toMatch(/security definer/i);
    expect(body.indexOf("public.is_admin()")).toBeGreaterThan(0);
    expect(body).toContain("errcode = '42501'");
    const advisory = body.indexOf(
      "pg_advisory_xact_lock(hashtextextended(v_order_id, 100))",
    );
    const rowLock = body.indexOf("where window_key = p_window_key for update");
    expect(advisory).toBeGreaterThan(0);
    expect(rowLock).toBeGreaterThan(advisory);
    expect(body).toContain("errcode = 'WC153'");
  });

  test("이미 완료한 줄은 그대로 돌려주고 처리 중이 아니면 거절한다", () => {
    expect(body).toContain("v_row.status = 'completed'");
    expect(body).toContain("v_row.status <> 'processing'");
    expect(body).toContain("errcode = 'WC154'");
  });

  test("완료 시각과 토스 취소 응답을 적고 이용권을 거둔다", () => {
    expect(body).toContain("status = 'completed'");
    expect(body).toContain("completed_at = now()");
    expect(body).toContain("toss_cancel = p_toss_cancel");
    expect(body).toContain("public.fn_manual_refund_apply_completion(");
  });

  test("완료 뒷일은 선택한 항목만 거두고 이용권이 하나도 안 남을 때만 주문을 환불로 닫는다", () => {
    expect(apply).not.toBe("");
    expect(apply).toContain("public.fn_revoke_program_access_for_order(");
    expect(apply).toContain("'refunded', 'refund_completed'");
    expect(apply).toContain("cardinality(p_order_item_ids) > 0");
    expect(apply).toContain("g.revoked_at is null");
    expect(apply).toContain("set status = 'refunded'");
    expect(sql).toMatch(
      /revoke all on function public\.fn_manual_refund_apply_completion\(text, uuid, bigint\[\]\) from public, anon, authenticated;/,
    );
  });

  test("공개와 익명 실행은 막고 로그인한 관리자 토큰에 연다", () => {
    const signature = "public.fn_manual_refund_finalize(text, jsonb)";
    expect(sql).toContain(`revoke all on function ${signature} from public;`);
    expect(sql).toContain(`revoke all on function ${signature} from anon;`);
    expect(sql).toContain(
      `grant execute on function ${signature} to authenticated;`,
    );
  });
});

describe("fn_manual_refund_fail", () => {
  const sql = migration("_manual_refund_fail.sql");
  const body = functionBody(sql, "fn_manual_refund_fail");

  test("처리 중 예약만 실패로 바꾸고 이용권과 주문은 건드리지 않는다", () => {
    expect(body).toMatch(/returns public\.manual_refunds/i);
    expect(body.indexOf("public.is_admin()")).toBeGreaterThan(0);
    expect(body.indexOf("pg_advisory_xact_lock")).toBeGreaterThan(
      body.indexOf("public.is_admin()"),
    );
    expect(body).toContain("where window_key = p_window_key for update");
    expect(body).toContain("v_row.status = 'failed'");
    expect(body).toContain("v_row.status <> 'processing'");
    expect(body).toContain("errcode = 'WC154'");
    expect(body).toContain("set status = 'failed'");
    expect(body).not.toContain("fn_revoke_program_access_for_order");
    expect(body).not.toContain("update public.orders");
  });

  test("공개와 익명 실행은 막고 로그인한 관리자 토큰에 연다", () => {
    const signature = "public.fn_manual_refund_fail(text)";
    expect(sql).toContain(`revoke all on function ${signature} from public;`);
    expect(sql).toContain(`revoke all on function ${signature} from anon;`);
    expect(sql).toContain(
      `grant execute on function ${signature} to authenticated;`,
    );
  });
});

describe("fn_manual_refund_complete_cash", () => {
  const sql = migration("_manual_refund_complete_cash.sql");
  const body = functionBody(sql, "fn_manual_refund_complete_cash");

  test("송금 증빙이 없으면 WC130 으로 막는다", () => {
    expect(body).toMatch(/returns public\.manual_refunds/i);
    expect(body.indexOf("public.is_admin()")).toBeGreaterThan(0);
    expect(body).toContain("nullif(btrim(p_transfer_proof), '')");
    expect(body).toContain("errcode = 'WC130'");
    expect(body.indexOf("errcode = 'WC130'")).toBeLessThan(
      body.indexOf("pg_advisory_xact_lock"),
    );
  });

  test("주문 잠금 아래에서 현금처리중 줄만 완료하고 아니면 WC154 로 막는다", () => {
    expect(body).toContain(
      "pg_advisory_xact_lock(hashtextextended(v_order_id, 100))",
    );
    expect(body).toContain("where m.id = p_manual_refund_id");
    expect(body).toContain("v_row.status <> 'cash_pending'");
    expect(body).toContain("errcode = 'WC154'");
    expect(body).toContain("errcode = 'WC153'");
  });

  test("완료 시각과 증빙을 적고 처리일 cash_pending_at 은 건드리지 않는다", () => {
    expect(body).toContain("status = 'completed'");
    expect(body).toContain("completed_at = now()");
    expect(body).toContain("transfer_proof = v_proof");
    expect(body).not.toContain("cash_pending_at =");
  });

  test("이용권 회수와 주문 종결은 완료 뒷일 함수가 한다", () => {
    expect(body).toContain("public.fn_manual_refund_apply_completion(");
  });

  test("공개와 익명 실행은 막고 로그인한 관리자 토큰에 연다", () => {
    const signature = "public.fn_manual_refund_complete_cash(bigint, text)";
    expect(sql).toContain(`revoke all on function ${signature} from public;`);
    expect(sql).toContain(`revoke all on function ${signature} from anon;`);
    expect(sql).toContain(
      `grant execute on function ${signature} to authenticated;`,
    );
  });

  test("현금처리중 수동처리 줄은 환불 처리 대장에 (source, id) 로 올라 현금 대기 목록이 그대로 읽는다", () => {
    const ledger = migration("_refund_ledger_manual.sql");
    expect(ledger).toContain('\'manual\'::"text" AS "source"');
    expect(ledger).toContain(
      '"m"."status" = ANY (ARRAY[\'completed\'::"text", \'cash_pending\'::"text"])',
    );
  });
});
