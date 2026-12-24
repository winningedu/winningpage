// 시스템 환불 신청(닫힌 주문의 가상계좌 입금)에 학부모가 환불계좌를 넣는 함수의 회귀 테스트(사용자 결정 2026-12-07).
// 로컬 스택은 공유라 적용하지 않고 문장 단위로 본다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_system_refund_account.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

test("학부모 본인만, 시스템이 만든 승인 신청에만 계좌를 넣는다", () => {
  expect(sql).toMatch(/security definer/i);
  expect(sql).toMatch(/for update/);
  expect(sql).toMatch(
    /v_row\.parent_profile_id is distinct from auth\.uid\(\)[\s\S]*?errcode = 'WC027'/,
  );
  expect(sql).toMatch(
    /not v_row\.created_by_system\s+or v_row\.status <> 'approved'[\s\S]*?errcode = 'WC134'/,
  );
});

// 관리자 처리(complete-refund, fn_start_cash_refund)와 같은 주문 잠금을 잡고, 토스 취소가 기록되면 계좌를 바꾸지 않는다(보안 검토 2026-12-07).
test("환불 함수들과 같은 주문 잠금을 먼저 잡고 토스 취소가 기록된 신청은 거부한다", () => {
  const lock = sql.indexOf(
    "perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));",
  );
  expect(lock).toBeGreaterThan(0);
  expect(lock).toBeLessThan(sql.indexOf("for update"));
  expect(sql).toMatch(
    /not v_row\.created_by_system\s+or v_row\.status <> 'approved'\s+or v_row\.toss_cancel is not null[\s\S]*?errcode = 'WC134'/,
  );
});

test("가상계좌 주문만 받고 세 칸을 모두 요구하며 계좌번호는 숫자만 저장한다", () => {
  expect(sql).toMatch(/\(v_order\.raw -> 'virtualAccount'\) is not null/);
  expect(sql).toMatch(/errcode = 'WC058'/);
  expect(sql).toMatch(
    /regexp_replace\(p_refund_account, '\[\^0-9\]', '', 'g'\)/,
  );
});

test("학부모 명의 계좌 표시는 학생이 결제한 주문에만 허용한다(WC131)", () => {
  expect(sql).toMatch(
    /p_account_parent_named[\s\S]*?v_order\.user_id is distinct from v_order\.student_profile_id[\s\S]*?errcode = 'WC131'/,
  );
});

test("로그인 사용자만 부른다(한 문장 한 줄)", () => {
  expect(sql).toMatch(
    /^revoke all on function public\.fn_set_system_refund_account\(bigint, text, text, text, boolean\) from public, anon;$/m,
  );
  expect(sql).toMatch(
    /^grant execute on function public\.fn_set_system_refund_account\(bigint, text, text, text, boolean\) to authenticated, service_role;$/m,
  );
});
