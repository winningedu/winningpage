// 수동처리 환불(manual_refunds) 마이그레이션 회귀 테스트.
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

describe("manual_refunds 표", () => {
  const sql = migration("_manual_refunds_table.sql");

  test("환불 한 건의 칸을 DESIGN 대로 갖는다", () => {
    expect(sql).toMatch(/create table public\.manual_refunds \(/);
    for (const column of [
      "id bigint generated always as identity primary key",
      "order_id text not null references public.orders (id)",
      "payer_user_id uuid not null references public.profiles (id)",
      "amount integer not null",
      "reason text not null",
      "request_date date not null",
      "refund_kind text not null",
      "refund_method text not null",
      "status text not null",
      "order_item_ids bigint[]",
      "adjusted boolean not null",
      "refund_bank text",
      "refund_account text",
      "refund_holder text",
      "account_parent_named boolean not null",
      "toss_cancel jsonb",
      "transfer_proof text",
      "window_key text not null",
      "request_fingerprint text not null",
      "processed_by uuid",
      "created_at timestamp with time zone not null default now()",
      "cash_pending_at timestamp with time zone",
      "completed_at timestamp with time zone",
    ]) {
      expect(sql).toContain(column);
    }
  });

  test("금액, 사유 길이, 종류, 방법, 상태를 검사로 묶는다", () => {
    expect(sql).toContain("check (amount > 0)");
    expect(sql).toContain("char_length(reason) between 1 and 200");
    expect(sql).toContain(
      "check (refund_kind in ('general', 'legal_guardian_cancel'))",
    );
    expect(sql).toContain("check (refund_method in ('카드취소', '계좌이체'))");
    expect(sql).toContain(
      "check (status in ('processing', 'completed', 'cash_pending', 'failed'))",
    );
    expect(sql).toContain("cardinality(order_item_ids) > 0");
  });

  test("창 키는 유일하고 주문별 조회 색인이 있다", () => {
    expect(sql).toContain(
      "constraint manual_refunds_window_key_key unique (window_key)",
    );
    expect(sql).toMatch(
      /create index manual_refunds_order_idx on public\.manual_refunds \(order_id\);/,
    );
  });

  test("RLS 를 켜고 관리자 조회만 열며 쓰기는 서버 함수로만 한다", () => {
    expect(sql).toContain(
      "alter table public.manual_refunds enable row level security;",
    );
    expect(sql).toMatch(
      /create policy manual_refunds_admin_select on public\.manual_refunds for select to authenticated using \(public\.is_admin\(\)\);/,
    );
    expect(sql).toContain(
      "revoke all on table public.manual_refunds from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant select on table public.manual_refunds to authenticated;",
    );
    expect(sql).toContain(
      "grant all on table public.manual_refunds to service_role;",
    );
    expect(sql).toMatch(
      /create or replace trigger trg_qa_admin_write_block before insert or delete or update on public\.manual_refunds for each statement execute function public\.fn_block_qa_admin_write\(\);/,
    );
  });
});

describe("fn_refund_max_amount", () => {
  const sql = migration("_refund_max_amount.sql");
  const body = functionBody(sql, "fn_refund_max_amount");

  test("결제 금액에서 대장에 올라간 온라인 환불과 수동처리 환불을 뺀다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(/returns integer/i);
    expect(body).toContain("o.amount");
    expect(body).toMatch(
      /from public\.refund_requests r\s+where r\.order_id = o\.id\s+and r\.status in \('completed', 'cash_pending'\)/,
    );
    // 처리 중 예약도 센다. 동시에 연 다른 창이 같은 돈을 또 돌려주지 못하게 한다.
    expect(body).toMatch(
      /from public\.manual_refunds m\s+where m\.order_id = o\.id\s+and m\.status in \('processing', 'completed', 'cash_pending'\)/,
    );
  });

  test("결제한 금액이 쿠폰 할인 뒤 금액이고 음수로 내려가지 않으며 없는 주문은 0이다", () => {
    expect(body).toContain("greatest(0,");
    expect(body).toMatch(/coalesce\(\(select/);
    expect(body).not.toContain("list_amount");
  });

  test("서버 함수 안에서만 부른다", () => {
    expect(sql).toContain(
      "revoke all on function public.fn_refund_max_amount(text) from public, anon, authenticated;",
    );
  });
});

describe("WC037 누적 상한은 수동처리 환불도 센다", () => {
  const sql = migration("_refund_cap_counts_manual.sql");

  // 직전 정의에서 함수 하나(CREATE 부터 $$; 까지).
  function previous(suffix: string, name: string): string {
    const source = migration(suffix);
    const start = source.indexOf(
      `CREATE OR REPLACE FUNCTION "public"."${name}"`,
    );
    return source.slice(start, source.indexOf("$$;", start + 200) + 3);
  }

  function inserted(
    suffix: string,
    name: string,
    anchor: string,
    insertion: string,
  ): string {
    const before = previous(suffix, name);
    expect(before.split(anchor)).toHaveLength(2);
    return before.replace(anchor, () => anchor + insertion);
  }

  test("fn_complete_refund 는 직전 정의에 수동처리 합계 한 문장만 더해 다시 만든다", () => {
    const expected = inserted(
      "_late_cancel_guard.sql",
      "fn_complete_refund",
      `     and r.status in ('completed', 'cash_pending')
     and r.id <> p_refund_request_id;
`,
      `
  -- 수동처리 환불(manual_refunds)도 같은 주문의 환불 누적에 든다. 처리 중 예약도 센다.
  select v_completed_amount + coalesce(sum(m.amount), 0) into v_completed_amount
    from public.manual_refunds m
   where m.order_id = v_row.order_id
     and m.status in ('processing', 'completed', 'cash_pending');
`,
    );
    const start = sql.indexOf(
      'CREATE OR REPLACE FUNCTION "public"."fn_complete_refund"',
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(sql.slice(start, start + expected.length)).toBe(expected);
  });

  test("fn_start_cash_refund 는 직전 정의에 수동처리 합계 한 문장만 더해 다시 만든다", () => {
    const expected = inserted(
      "_auto_cancel_refund.sql",
      "fn_start_cash_refund",
      `     and r.status in ('completed', 'cash_pending')
     and r.id <> p_refund_request_id;
`,
      `
  -- 수동처리 환불(manual_refunds)도 같은 주문의 환불 누적에 든다. 처리 중 예약도 센다.
  select v_settled_amount + coalesce(sum(m.amount), 0) into v_settled_amount
    from public.manual_refunds m
   where m.order_id = v_row.order_id
     and m.status in ('processing', 'completed', 'cash_pending');
`,
    );
    const start = sql.indexOf(
      'CREATE OR REPLACE FUNCTION "public"."fn_start_cash_refund"',
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(sql.slice(start, start + expected.length)).toBe(expected);
  });

  test("fn_refund_completed_amount 는 신청 상한 검사와 견적이 같이 쓰므로 수동처리 환불을 더한다", () => {
    const body = functionBody(sql, "fn_refund_completed_amount");
    expect(body).toMatch(/returns integer/i);
    expect(body).toMatch(
      /from public\.refund_requests\s+where order_id = p_order_id\s+and status = 'completed'/,
    );
    expect(body).toMatch(
      /from public\.manual_refunds\s+where order_id = p_order_id\s+and status in \('processing', 'completed', 'cash_pending'\)/,
    );
  });
});

describe("fn_manual_refund_available", () => {
  const sql = migration("_manual_refund_available.sql");
  const body = functionBody(sql, "fn_manual_refund_available");

  test("결제가 끝난 주문이고 최대 환불 금액이 1원 이상일 때만 참이다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(/returns boolean/i);
    expect(body).toContain("o.status in ('paid', 'refunded')");
    expect(body).toContain("public.fn_refund_max_amount(o.id) >= 1");
    // 없는 주문은 거짓이다.
    expect(body).toMatch(/coalesce\(\(/);
  });

  test("열린 온라인 신청이 있으면 막고 학부모가 반려한 신청은 열린 신청으로 보지 않는다", () => {
    expect(body).toMatch(
      /from public\.refund_requests r\s+where r\.order_id = o\.id\s+and r\.status in \('requested', 'reviewing', 'approved', 'processing', 'cash_pending'\)\s+and r\.approval_status <> 'rejected'/,
    );
  });

  test("처리 중인 수동처리 예약은 막고 신청 없이 현금처리중인 수동처리는 막지 않는다", () => {
    expect(body).toMatch(
      /from public\.manual_refunds m\s+where m\.order_id = o\.id\s+and m\.status = 'processing'/,
    );
    expect(body).not.toMatch(/m\.status[^;]*cash_pending/);
  });

  test("서버가 읽는 뷰 안에서만 부른다", () => {
    expect(sql).toContain(
      "revoke all on function public.fn_manual_refund_available(text) from public, anon, authenticated;",
    );
  });
});

describe("admin_revenue_items 뷰의 manual_refund_available 칸", () => {
  const sql = migration("_revenue_manual_refund_available.sql");

  function viewDefinition(source: string): string {
    const start = source.indexOf(
      'CREATE OR REPLACE VIEW "public"."admin_revenue_items"',
    );
    return source.slice(start, source.indexOf(";\n", start) + 2);
  }

  test("직전 뷰 정의에 칸 하나를 맨 끝에 붙인 것 말고는 그대로다", () => {
    const previous = viewDefinition(migration("_auto_cancel_refund.sql"));
    const anchor = 'AS "easy_pay_provider"\n';
    expect(previous.split(anchor)).toHaveLength(2);
    const expected = previous.replace(
      anchor,
      () =>
        `AS "easy_pay_provider",\n    "public"."fn_manual_refund_available"("a"."order_id") AS "manual_refund_available"\n`,
    );
    expect(viewDefinition(sql)).toBe(expected);
  });
});

describe("fn_manual_refund_context", () => {
  const sql = migration("_manual_refund_context.sql");
  const body = functionBody(sql, "fn_manual_refund_context");

  test("관리자만 부르고 읽기만 하며 없는 주문은 WC010 이다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(/returns jsonb/i);
    expect(body).toMatch(/security definer/i);
    expect(body).toMatch(
      /if not public\.is_admin\(\) then\s+raise exception 'not_authorized' using errcode = '42501';/,
    );
    expect(body).toMatch(
      /raise exception 'order_not_found' using errcode = 'WC010'/,
    );
    expect(body).not.toMatch(/\b(insert into|update public|delete from)\b/i);
  });

  test("창이 쓰는 값을 모두 돌려준다", () => {
    for (const key of [
      "available",
      "max_refund",
      "order_status",
      "paid_at",
      "list_amount",
      "discount_amount",
      "amount",
      "payer_name",
      "student_name",
      "payer_time_zone",
      "time_zone_missing",
      "today_in_payer_zone",
      "paid_date_in_payer_zone",
      "is_virtual_account",
      "student_paid",
      "refund_account_hint",
      "has_live_pass",
      "items",
    ]) {
      expect(body).toContain(`'${key}'`);
    }
    expect(body).toContain("public.fn_manual_refund_available(p_order_id)");
    expect(body).toContain("public.fn_refund_max_amount(p_order_id)");
  });

  test("오늘과 결제일은 결제한 사람의 시간대로 자르고 시간대가 없으면 기본값 없이 비운다", () => {
    expect(body).toContain("p.time_zone");
    expect(body).toContain("public.fn_local_date(now(), v_tz)");
    expect(body).toContain("public.fn_local_date(v_order.paid_at, v_tz)");
    expect(body).toMatch(/v_tz is null/);
    expect(body).toContain("'time_zone_missing', v_tz is null");
  });

  test("학생 결제는 동의만 함 주문이고 가상계좌는 raw 로 가른다", () => {
    expect(body).toContain("v_order.approval_method = 'consent_only'");
    expect(body).toContain("v_order.raw -> 'virtualAccount'");
  });

  test("환불 계좌 안내는 학생 결제 주문에서 학생 명의 계좌를 학부모 명의 계좌보다 먼저 고른다", () => {
    expect(body).toMatch(/order by r\.account_parent_named, r\.id desc/);
    expect(body).toContain("'parent_named', r.account_parent_named");
  });

  test("항목마다 이용권이 남았는지와 이미 거뒀는지를 센다", () => {
    expect(body).toContain("performance_credit_ledger");
    expect(body).toContain("g.revoked_at is null");
    expect(body).toContain("'order_item_id', oi.id");
    expect(body).toContain("'live'");
    expect(body).toContain("'revoked'");
  });

  test("로그인한 관리자가 부르고 anon 은 막는다", () => {
    expect(sql).toContain(
      "revoke all on function public.fn_manual_refund_context(text) from public, anon;",
    );
    expect(sql).toContain(
      "grant execute on function public.fn_manual_refund_context(text) to authenticated;",
    );
  });
});

describe("admin_refund_ledger 는 온라인 신청 줄과 수동처리 줄을 합친다", () => {
  const sql = migration("_refund_ledger_manual.sql");

  function viewDefinition(source: string): string {
    const start = source.indexOf(
      'CREATE OR REPLACE VIEW "public"."admin_refund_ledger"',
    );
    return source.slice(start, source.indexOf(";\n", start) + 2);
  }

  const reasonLabel = `concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label"\n`;

  test("온라인 신청 쪽은 직전 정의에 source 와 request_date 만 맨 끝에 붙인 것이다", () => {
    const previous = viewDefinition(migration("_settlement_closed_days.sql"));
    expect(previous.split(reasonLabel)).toHaveLength(2);
    const expected = previous
      .replace(
        reasonLabel,
        () =>
          `concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label",\n    'request'::"text" AS "source",\n    NULL::"date" AS "request_date"\n`,
      )
      .replace(/;\n$/, "\nUNION ALL\n");
    expect(viewDefinition(sql).startsWith(expected)).toBe(true);
  });

  test("수동처리 쪽은 처리완료와 현금처리중만 싣고 처리일과 사유 꼬리표와 요청일을 단다", () => {
    const view = viewDefinition(sql);
    const manual = view.slice(view.indexOf("UNION ALL"));
    expect(view).toContain("WITH (\"security_invoker\"='on')");
    expect(manual).toContain('FROM ((((("public"."manual_refunds" "m"');
    expect(manual).toContain(
      `WHERE ("m"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]))`,
    );
    // 처리일은 온라인 신청과 같은 규칙이다(현금 환급은 현금처리중으로 올린 시각, 완료해도 바뀌지 않는다).
    expect(manual).toContain(
      'COALESCE("m"."cash_pending_at", "m"."completed_at") AS "processed_at"',
    );
    expect(manual).toContain(
      `concat_ws(' ', "m"."reason", '(수기 접수)') AS "reason_label"`,
    );
    expect(manual).toContain('\'manual\'::"text" AS "source"');
    expect(manual).toContain('"m"."request_date" AS "request_date"');
    expect(manual).toContain('"m"."amount" AS "refund_amount"');
  });

  test("일일 정산 합계는 대장을 처리일로 모으므로 수동처리 줄도 온라인 줄과 같은 날에 센다", () => {
    const settlement = migration("_settlement_closed_days.sql");
    expect(settlement).toContain("from public.admin_refund_ledger l");
    expect(settlement).toContain("public.fn_local_date(l.processed_at, p_tz)");
    expect(settlement).toContain("l.refund_amount::numeric");
    // 대장 뷰의 처리일 칸이 두 줄 모두 같은 이름으로 있어야 위 합계가 그대로 돈다.
    expect(viewDefinition(sql).match(/AS "processed_at"/g)).toHaveLength(2);
  });
});
