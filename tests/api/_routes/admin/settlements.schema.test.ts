// 일일 정산 마감 스키마(REV-06#1, #4) 회귀 테스트. 살아 있는 DB 없이 마이그레이션 원문을 읽는다(refundStates.test.ts 와 같은 방식).
// 실제 실행 검증은 CI 재생 리허설 몫이다.

import { describe, expect, test } from "vitest";
import {
  grantRevokeLines,
  hasExecute,
  MIGRATIONS_SQL,
  revokesPublic,
} from "../../../../supabase/grants/migrationGrants.js";

// 가장 나중 정의(CREATE 부터 다음 $$; 까지).
function lastFunction(name: string): string {
  const lower = MIGRATIONS_SQL.toLowerCase();
  const start = lower.lastIndexOf(`create or replace function public.${name}(`);
  if (start < 0) return "";
  return MIGRATIONS_SQL.slice(start, lower.indexOf("$$;", start));
}

// fn_settlement_days 와 거기서 빼낸 계산 함수들을 합친 원문.
function settlementCalc(): string {
  return [
    "fn_settlement_money",
    "fn_settlement_open_months",
    "fn_settlement_payment_days",
    "fn_settlement_days",
  ]
    .map(lastFunction)
    .join("\n");
}

function tableDdl(name: string): string {
  const lower = MIGRATIONS_SQL.toLowerCase();
  const start = lower.lastIndexOf(`create table public.${name}`);
  if (start < 0) return "";
  return MIGRATIONS_SQL.slice(start, lower.indexOf(");", start)).toLowerCase();
}

describe("settlement_closings", () => {
  const ddl = tableDdl("settlement_closings");

  test("정산일 하나가 기본 키라 같은 날을 두 번 마감할 수 없다", () => {
    expect(ddl).toMatch(/settlement_date date primary key/);
  });

  test("마감 때 합계 다섯 칸과 마감한 관리자, 마감 시각을 남긴다", () => {
    for (const column of [
      "sale_amount",
      "discount_amount",
      "paid_amount",
      "refund_amount",
      "net_amount",
      "closed_by",
      "closed_at",
    ]) {
      expect(ddl, column).toContain(column);
    }
  });

  test("RLS 를 켜고 정책을 두지 않아 서버(service_role)만 읽고 쓴다", () => {
    const sql = MIGRATIONS_SQL.toLowerCase();
    expect(sql).toContain(
      "alter table public.settlement_closings enable row level security",
    );
    expect(sql).not.toMatch(
      /create policy [^;]* on public\.settlement_closings/,
    );
  });

  test("QA 계정 쓰기 차단 트리거를 달아 둔다", () => {
    expect(MIGRATIONS_SQL).toMatch(
      /create or replace trigger trg_qa_admin_write_block before insert or delete or update on public\.settlement_closings for each statement execute function public\.fn_block_qa_admin_write\(\);/,
    );
  });
});

describe("fn_settlement_days", () => {
  const fn = settlementCalc();

  test("판매, 감면, 실납부는 매출 내역을 결제일로, 환불은 환불 처리 대장에 올라간 날로 모은다", () => {
    expect(fn).toContain("public.admin_revenue_items");
    expect(fn).toContain("public.fn_local_date(i.paid_at, p_tz)");
    expect(fn).toContain("public.admin_refund_ledger");
    expect(fn).toContain("public.fn_local_date(l.processed_at, p_tz)");
  });

  test("결제일의 마감에 들어간 결제는 저장된 날이 아니라 결제일에 남는다", () => {
    expect(fn).toMatch(
      /c\.closed_at >= coalesce\(o\.paid_recorded_at, i\.paid_at\)/,
    );
  });

  test("결제가 저장된 날은 주문의 paid_recorded_at 을 시간대로 자른 날이고, 없으면 결제일이다", () => {
    expect(fn).toContain("join public.orders o on o.id = i.order_id");
    expect(fn).toMatch(
      /public\.fn_local_date\(coalesce\(o\.paid_recorded_at, i\.paid_at\), p_tz\)/,
    );
  });

  test("결제일이 닫힌 날이면 저장된 날로 옮기고 닫히지 않았으면 결제일에 그대로 둔다(REV-06#1)", () => {
    expect(fn).toMatch(
      /case when [\s\S]*then e\.saved_day else e\.natural_day end as settled_on/,
    );
  });

  test("닫힌 날은 마감한 날과, 이번 달 전의 달 가운데 마감하지 않은 줄이 없는 달에 속한 날이다(REV-07#2)", () => {
    expect(fn).toContain("public.settlement_closings");
    expect(fn).toContain("to_char(e.natural_day, 'YYYY-MM')");
    expect(fn).toMatch(/open_months/);
  });

  test("월 마감 판정은 달이 끝난 뒤 저장된 기록을 보지 않아 완료한 달이 바뀌지 않는다", () => {
    expect(fn).toMatch(
      /to_char\(e\.saved_day, 'YYYY-MM'\) = to_char\(e\.natural_day, 'YYYY-MM'\)/,
    );
  });

  test("기간 끝은 정산일(시간대의 날짜)로 자르고 마감한 날은 찍어 둔 값을 돌려준다", () => {
    expect(fn).toMatch(/p_from is null or l\.settled_on >= p_from/);
    expect(fn).toMatch(/p_to is null or l\.settled_on <= p_to/);
    expect(fn).toContain("public.settlement_closings");
  });

  test("기록이 있는 날만 줄이 생기고 닫힌 날에는 새 줄이 생기지 않는다", () => {
    expect(fn).not.toContain("generate_series");
    expect(fn).toMatch(/where not \(/);
  });
});

describe("fn_close_settlement", () => {
  const fn = lastFunction("fn_close_settlement");

  test("오늘과 앞날은 WC140 으로 막고, 계산과 기록을 한 문장으로 한다", () => {
    expect(fn).toContain("public.fn_local_date(now(), p_tz)");
    expect(fn).toContain("errcode = 'WC140'");
    expect(fn.toLowerCase()).toMatch(
      /insert into public\.settlement_closings[\s\S]*from public\.fn_settlement_days\(p_tz, p_date, p_date\)/,
    );
  });
});

describe("orders.paid_recorded_at", () => {
  const sql = MIGRATIONS_SQL.toLowerCase();

  test("결제일이 처음 채워질 때 서버 시각을 한 번 찍는 트리거가 있다", () => {
    expect(sql).toMatch(
      /alter table public\.orders\s+add column paid_recorded_at timestamp with time zone/,
    );
    const fnText = lastFunction("fn_orders_stamp_paid_recorded_at");
    // 마감과 겹친 결제가 빠지지 않게, 마감이 끝나기를 기다린 뒤의 시각을 찍는다.
    expect(fnText).toMatch(
      /pg_advisory_xact_lock_shared\(hashtextextended\('settlement_closing', 0\)\);\s+new\.paid_recorded_at := clock_timestamp\(\);/,
    );
    expect(fnText).toContain("old.paid_at is not null");
    expect(sql).toMatch(
      /create or replace trigger trg_orders_stamp_paid_recorded_at before insert or update of paid_at on public\.orders for each row execute function public\.fn_orders_stamp_paid_recorded_at\(\)/,
    );
  });
});

describe("admin_refund_ledger 처리일", () => {
  test("현금 환급을 완료 처리해도 처리일이 바뀌지 않게 현금처리중으로 올린 시각을 먼저 쓴다(REV-04#2)", () => {
    const lower = MIGRATIONS_SQL.toLowerCase();
    const start = lower.lastIndexOf(
      'create or replace view "public"."admin_refund_ledger"',
    );
    const view = lower.slice(start, lower.indexOf(";", start));
    expect(view).toContain(
      'coalesce("r"."cash_pending_at", "r"."completed_at") as "processed_at"',
    );
  });
});

describe("admin_refund_ledger 정정 줄", () => {
  test("정정 줄은 올라간 날의 환불금액에 음수로 센다(REV-04#8.5, REV-06#1.4)", () => {
    const lower = MIGRATIONS_SQL.toLowerCase();
    const start = lower.lastIndexOf(
      'create or replace view "public"."admin_refund_ledger"',
    );
    const view = lower.slice(start, lower.indexOf(";\n", start));
    // 정정 줄은 음수 금액이고 정정한 시각에 올라간다. 원래 줄은 올라간 시각 그대로 남는다.
    expect(view).toMatch(/-\s*"c"\."amount" as "refund_amount"/);
    expect(view).toContain('"c"."created_at" as "processed_at"');
    expect(view).toContain('"c"."original_processed_at" as "processed_at"');
    // 일일 정산은 대장 뷰의 환불금액을 올라간 날로 모으므로 음수 줄이 그대로 합에 든다.
    const settle = settlementCalc().toLowerCase();
    expect(settle).toMatch(
      /from public\.admin_refund_ledger l[\s\S]*?where l\.processed_at is not null/,
    );
    expect(settle).not.toMatch(/l\.refund_amount\s*>\s*0/);
  });
});

describe("권한", () => {
  test("트리거 함수는 PUBLIC, anon, authenticated 에서 회수한다", () => {
    const acl = grantRevokeLines("fn_orders_stamp_paid_recorded_at");
    expect(revokesPublic(acl)).toBe(true);
    expect(hasExecute(acl, "anon")).toBe(false);
    expect(hasExecute(acl, "authenticated")).toBe(false);
  });

  test.each([
    "fn_settlement_days",
    "fn_settlement_money",
    "fn_settlement_open_months",
    "fn_settlement_payment_days",
    "fn_close_settlement",
  ])("%s 는 서버(service_role)만 실행한다", (name) => {
    const acl = grantRevokeLines(name);
    expect(revokesPublic(acl)).toBe(true);
    expect(hasExecute(acl, "anon")).toBe(false);
    expect(hasExecute(acl, "authenticated")).toBe(false);
    expect(hasExecute(acl, "service_role")).toBe(true);
  });
});
