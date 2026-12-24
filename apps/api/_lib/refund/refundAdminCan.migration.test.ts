// 환불 DB 함수의 관리자 확인을 환불 처리 권한(fn_admin_can('refundRequests', 'edit'))으로 맞추는 마이그레이션 회귀 테스트(REV-01#19).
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

const EDIT_GUARD =
  /if not public\.fn_admin_can\('refundRequests', 'edit'\) then\s+raise exception 'not_authorized' using errcode = '42501';/;

describe("fn_manual_refund_reserve", () => {
  const sql = migration("_manual_refund_reserve_admin_can.sql");
  const body = functionBody(sql, "fn_manual_refund_reserve");

  test("환불 처리 권한(edit)이 없으면 42501 로 막고 is_admin 만으로는 열지 않는다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(EDIT_GUARD);
    expect(body).not.toContain("is_admin()");
  });

  test("이용권이 남은 항목이 없으면 법정대리인 취소를 WC157 로 막는다", () => {
    expect(body).toMatch(
      /p_kind = 'legal_guardian_cancel' and cardinality\(v_live\) = 0 then\s+raise exception '이용권이 남은 항목이 없어 법정대리인 취소를 할 수 없습니다\.' using errcode = 'WC157';/,
    );
  });

  test("권한 확인 말고는 직전 정의의 시그니처와 권한 부여를 그대로 둔다", () => {
    expect(sql).toMatch(
      /revoke all on function public\.fn_manual_refund_reserve\(text, text, integer, text, date, text, text, bigint\[\], boolean, text, text, text, text\) from public;/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.fn_manual_refund_reserve\(text, text, integer, text, date, text, text, bigint\[\], boolean, text, text, text, text\) to authenticated;/,
    );
  });
});

describe("fn_manual_refund_context", () => {
  const sql = migration("_manual_refund_context_admin_can_payer.sql");
  const body = functionBody(sql, "fn_manual_refund_context");

  test("환불 처리 권한(edit)이 없으면 42501 로 막는다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(
      /if not public\.fn_admin_can\('refundRequests', 'edit'\) then\s+raise exception 'not_authorized' using errcode = '42501';/,
    );
    expect(body).not.toContain("is_admin()");
  });

  test("결제자는 승인된 결제나 발급된 가상계좌가 있는 주문에서만 orders.user_id 로 정하고 아니면 null 이다", () => {
    expect(body).toMatch(
      /if v_order\.paid_at is not null or v_virtual then\s+select p\.name into v_payer_name\s+from public\.profiles p\s+where p\.id = v_order\.user_id;\s+end if;/,
    );
  });
});

describe("나머지 환불 처리 함수", () => {
  const sql = migration("_refund_functions_admin_can.sql");

  test.each([
    "fn_admin_requote_refund",
    "fn_complete_refund",
    "fn_admin_transition_refund",
    "fn_start_cash_refund",
    "fn_complete_cash_refund",
    "fn_manual_refund_finalize",
    "fn_manual_refund_fail",
    "fn_manual_refund_complete_cash",
  ])("%s 는 환불 처리 권한(edit)이 없으면 42501 로 막는다", (name) => {
    const body = functionBody(sql, name);
    expect(body).not.toBe("");
    expect(body).toMatch(EDIT_GUARD);
    expect(body).not.toContain("is_admin()");
  });
});

describe("환불 표 RLS 정책", () => {
  const sql = migration("_refund_policies_admin_can.sql");

  test("조회 정책은 환불 처리 권한 view 로 연다", () => {
    expect(sql).toMatch(
      /alter policy "refund_requests select own" on public\.refund_requests\s+using \(auth\.uid\(\) = student_profile_id or auth\.uid\(\) = parent_profile_id or public\.fn_admin_can\('refundRequests', 'view'\)\);/,
    );
    expect(sql).toMatch(
      /alter policy refund_requests_admin_select_all on public\.refund_requests\s+using \(public\.fn_admin_can\('refundRequests', 'view'\)\);/,
    );
    expect(sql).toMatch(
      /alter policy manual_refunds_admin_select on public\.manual_refunds\s+using \(public\.fn_admin_can\('refundRequests', 'view'\)\);/,
    );
  });

  test("쓰기 정책은 환불 처리 권한 edit 로 연다", () => {
    expect(sql).toMatch(
      /alter policy refund_requests_admin_update_all on public\.refund_requests\s+using \(public\.fn_admin_can\('refundRequests', 'edit'\)\)\s+with check \(public\.fn_admin_can\('refundRequests', 'edit'\)\);/,
    );
    expect(sql).toMatch(
      /alter policy refunds_admin_all on public\.refunds\s+using \(public\.fn_admin_can\('refundRequests', 'edit'\)\)\s+with check \(public\.fn_admin_can\('refundRequests', 'edit'\)\);/,
    );
  });

  test("is_admin 만으로 여는 정책을 남기지 않는다", () => {
    expect(sql.replace(/^--.*$/gm, "")).not.toContain("is_admin");
  });
});
