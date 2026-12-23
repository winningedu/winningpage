// 늦은 승인 토스 취소 차단 함수와 서버 전용 컬럼 가드 확장 마이그레이션 회귀 테스트.
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_late_cancel_guard.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

// 함수 정의 하나(CREATE 부터 $$; 까지).
function functionBody(name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("$$", start) + 2) + 3);
}

test("fn_late_cancel_blocked 는 주문 잠금 아래에서 토스 거절, 현금 처리, 토스 취소 기록이 있는 시스템 환불 신청을 차단으로 답한다", () => {
  const body = functionBody("fn_late_cancel_blocked");
  expect(body).not.toBe("");
  expect(body).toContain(
    "pg_advisory_xact_lock(hashtextextended(p_order_id, 100))",
  );
  expect(body).toContain("created_by_system");
  expect(body).toContain("card_cancel_refused_at is not null");
  expect(body).toContain("r.status in ('cash_pending', 'completed')");
  expect(body).toContain("toss_cancel is not null");
  expect(body).toMatch(/returns boolean/i);
});

test("fn_late_cancel_blocked 는 서버 키만 부른다", () => {
  expect(sql).toMatch(
    /revoke all on function public\.fn_late_cancel_blocked\(text\) from public, anon, authenticated;/,
  );
  expect(sql).toMatch(
    /grant execute on function public\.fn_late_cancel_blocked\(text\) to service_role;/,
  );
});

// fn_complete_refund 는 직전 정의(_auto_cancel_refund.sql)에 가드 하나만 더해 다시 만든다.
function previousCompleteRefund(): string {
  const file = fs
    .readdirSync(MIGRATIONS)
    .find((name) => name.endsWith("_auto_cancel_refund.sql"));
  const source = file
    ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8")
    : "";
  const start = source.indexOf(
    'CREATE OR REPLACE FUNCTION "public"."fn_complete_refund"',
  );
  return source.slice(start, source.indexOf("$$;", start + 200) + 3);
}

test("fn_complete_refund 는 토스 거절 전의 시스템 환불 신청을 현금 경로로 완료하지 못하게 WC132 로 막고 나머지 본문은 그대로다", () => {
  const guard = `  -- 시스템이 만든 환불은 토스가 취소할 수 없다고 답하기 전에는 현금 경로로 완료하지 못한다(fn_start_cash_refund 와 같은 WC132).
  -- 관리자 토큰의 직접 UPDATE 로 현금처리중과 송금 증빙을 채워도 여기서 막는다.
  if v_row.status = 'cash_pending'
     and v_row.created_by_system
     and v_row.card_cancel_refused_at is null then
    raise exception 'card_cancel_still_possible' using errcode = 'WC132';
  end if;

`;
  const anchor = "  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다";
  const previous = previousCompleteRefund();
  expect(previous).toContain(anchor);
  const expected = previous.replace(anchor, () => guard + anchor);
  const start = sql.indexOf(
    'CREATE OR REPLACE FUNCTION "public"."fn_complete_refund"',
  );
  expect(start).toBeGreaterThanOrEqual(0);
  expect(sql.slice(start, start + expected.length)).toBe(expected);
});

test("서버 전용 컬럼 가드는 anon, authenticated 의 직접 UPDATE 가 시스템 환불 신청을 현금처리중으로 넘기거나 방법, 증빙, 토스 취소를 바꾸지 못하게 막는다", () => {
  const body = functionBody("fn_refund_requests_guard_server_columns");
  expect(body).not.toBe("");
  // SECURITY INVOKER 여야 current_user 가 호출자 역할로 남는다(definer 면 늘 소유자다).
  expect(body).not.toMatch(/security definer/i);
  expect(body).toContain("current_user in ('anon', 'authenticated')");
  // 기존 두 컬럼 보호는 그대로다.
  expect(body).toContain(
    "new.card_cancel_refused_at is distinct from old.card_cancel_refused_at",
  );
  expect(body).toContain(
    "new.created_by_system is distinct from old.created_by_system",
  );
  expect(body).toContain("old.created_by_system");
  expect(body).toContain("new.status = 'cash_pending'");
  expect(body).toContain("old.status is distinct from 'cash_pending'");
  for (const column of ["refund_method", "transfer_proof", "toss_cancel"]) {
    expect(body).toContain(`new.${column} is distinct from old.${column}`);
  }
  expect(body).toContain("errcode = 'WC136'");
});

test("서버 전용 컬럼 가드 트리거는 넓힌 컬럼 목록의 UPDATE 에서 돈다", () => {
  expect(sql).toMatch(
    /create or replace trigger trg_refund_requests_guard_server_columns before update of card_cancel_refused_at, created_by_system, status, refund_method, transfer_proof, toss_cancel on public\.refund_requests for each row execute function public\.fn_refund_requests_guard_server_columns\(\);/,
  );
});
