// 일일 정산 마감 스키마(REV-06#1, #4) 회귀 테스트. 살아 있는 DB 없이 마이그레이션 원문을 읽는다(refundStates.test.ts 와 같은 방식).
// 실제 실행 검증은 CI 재생 리허설 몫이다.

import { describe, expect, test } from "vitest";
import {
  grantRevokeLines,
  hasExecute,
  MIGRATIONS_SQL,
  revokesPublic,
} from "../../../supabase/grants/migrationGrants.js";

// 가장 나중 정의(CREATE 부터 다음 $$; 까지).
function lastFunction(name: string): string {
  const lower = MIGRATIONS_SQL.toLowerCase();
  const start = lower.lastIndexOf(`create or replace function public.${name}(`);
  if (start < 0) return "";
  return MIGRATIONS_SQL.slice(start, lower.indexOf("$$;", start));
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
});

describe("fn_settlement_days", () => {
  const fn = lastFunction("fn_settlement_days");

  test("판매, 감면, 실납부는 매출 내역을 결제일로, 환불은 환불 처리 대장을 처리일로 모은다", () => {
    expect(fn).toContain("public.admin_revenue_items");
    expect(fn).toContain("public.fn_local_date(i.paid_at, p_tz)");
    expect(fn).toContain("public.admin_refund_ledger");
    expect(fn).toContain("public.fn_local_date(l.processed_at, p_tz)");
  });

  test("기간 끝은 시간대의 하루 시작으로 자르고 마감한 날은 찍어 둔 값을 돌려준다", () => {
    expect(fn).toContain("public.fn_day_start(p_from, p_tz)");
    expect(fn).toContain("public.fn_day_start(p_to + 1, p_tz)");
    expect(fn).toContain("public.settlement_closings");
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

describe("권한", () => {
  test.each(["fn_settlement_days", "fn_close_settlement"])(
    "%s 는 서버(service_role)만 실행한다",
    (name) => {
      const acl = grantRevokeLines(name);
      expect(revokesPublic(acl)).toBe(true);
      expect(hasExecute(acl, "anon")).toBe(false);
      expect(hasExecute(acl, "authenticated")).toBe(false);
      expect(hasExecute(acl, "service_role")).toBe(true);
    },
  );
});
