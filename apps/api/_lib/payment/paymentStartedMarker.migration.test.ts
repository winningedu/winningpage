// 결제 시작 표시(orders.payment_started_at) 마이그레이션 회귀 테스트.
// fn_respond_enrollment 는 통째로 다시 쓰므로, 원래 본문이 그대로 남았는지와 반려 게이트가 잠근 뒤에 들어갔는지를 문자열로 잠근다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function read(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

const sql = read("_payment_started_marker.sql");
const before = read("_coupon_valid_from.sql");

// 함수 정의 하나의 본문(CREATE 부터 $$; 까지).
function functionBody(source: string, name: string): string {
  const start = source.search(
    new RegExp(
      `create or replace function (?:"public"\\.|public\\.)"?${name}"?\\(`,
      "i",
    ),
  );
  if (start < 0) return "";
  return source.slice(
    start,
    source.indexOf("$$;", source.indexOf("$$", start) + 2),
  );
}

test("orders 에 결제 시작 시각 컬럼을 더한다", () => {
  expect(sql).toMatch(
    /alter table public\.orders\s+add column payment_started_at timestamptz;/i,
  );
});

test("표시가 무시되는 시간은 함수 하나가 정하고 5분이다(함수 최대 실행 시간 300초)", () => {
  const body = functionBody(sql, "fn_order_payment_hold_interval");
  expect(body).toContain("select interval '5 minutes'");
});

test("fn_respond_enrollment 는 원래 본문 그대로 두고 반려만 결제 중이면 WC060 으로 막는다", () => {
  const body = functionBody(sql, "fn_respond_enrollment");
  const old = functionBody(before, "fn_respond_enrollment");
  expect(body).not.toBe("");
  const gate =
    /\n {2}-- 학생이 결제를 시작한[\s\S]*?raise exception 'payment_in_progress' using errcode = 'WC060';\n {2}end if;\n/;
  expect(body).toMatch(gate);
  expect(body.replace(gate, "")).toBe(old);
  expect(body).toContain(
    "v_order.payment_started_at > v_now - public.fn_order_payment_hold_interval()",
  );
  // 같은 주문 행을 잠근 뒤에 본다.
  expect(body.indexOf("for update")).toBeLessThan(body.indexOf("WC060"));
  expect(body.indexOf("WC040")).toBeLessThan(body.indexOf("WC060"));
});

test("fn_claim_order_payment 는 주문을 잠그고 검사한 뒤 표시를 남기고 서버 전용이다", () => {
  const body = functionBody(sql, "fn_claim_order_payment");
  expect(body).toMatch(/security definer/i);
  expect(body).toContain("for update");
  for (const reason of [
    "not_approved",
    "refunded",
    "already_processed",
    "payer_mismatch",
    "parent_link_removed",
  ]) {
    expect(body).toContain(`'${reason}'`);
  }
  expect(body).toContain(
    "fn_is_linked_pair(v_order.student_profile_id, v_order.parent_profile_id)",
  );
  expect(body).toMatch(/set payment_started_at = v_now/);
  expect(sql).toMatch(
    /revoke all on function public\.fn_claim_order_payment\(text, uuid\) from public, anon, authenticated;/,
  );
  expect(sql).toMatch(
    /grant execute on function public\.fn_claim_order_payment\(text, uuid\) to service_role;/,
  );
});

test("fn_release_order_payment 는 이 요청이 남긴 시각일 때만 지우고 서버 전용이다", () => {
  const body = functionBody(sql, "fn_release_order_payment");
  expect(body).toMatch(/set payment_started_at = null/);
  expect(body).toContain("payment_started_at = p_started_at");
  expect(sql).toMatch(
    /revoke all on function public\.fn_release_order_payment\(text, timestamptz\) from public, anon, authenticated;/,
  );
  expect(sql).toMatch(
    /grant execute on function public\.fn_release_order_payment\(text, timestamptz\) to service_role;/,
  );
});
