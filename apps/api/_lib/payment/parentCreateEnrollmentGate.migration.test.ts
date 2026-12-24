// fn_parent_create_enrollment 결제 중 상품 변경 차단 마이그레이션 회귀 테스트.
// 함수를 통째로 다시 쓰므로 원래 본문이 그대로 남았는지와 게이트가 잠근 뒤, 상태 검사 다음에 들어갔는지를 문자열로 잠근다.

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

const sql = read("_parent_create_enrollment_payment_gate.sql");
const before = read("_utc_drop_legacy_kst.sql");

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

test("fn_parent_create_enrollment 는 원래 본문 그대로 두고 결제 중이면 WC060 으로 막는다", () => {
  const body = functionBody(sql, "fn_parent_create_enrollment");
  // 새 정의는 주석의 긴 줄표만 쉼표로 바꿨다(저장소 문자 규칙).
  const old = functionBody(before, "fn_parent_create_enrollment").replaceAll(
    " \u2014 ",
    ", ",
  );
  expect(body).not.toBe("");
  const gate =
    /\n {2}-- 학생이 결제를 시작한[\s\S]*?raise exception 'payment_in_progress' using errcode = 'WC060';\n {2}end if;\n/;
  expect(body).toMatch(gate);
  expect(body.replace(gate, "")).toBe(old);
  expect(body).toContain(
    "v_order.payment_started_at > now() - public.fn_order_payment_hold_interval()",
  );
  // 같은 주문 행을 잠그고 상태 검사(WC053)를 거친 뒤에 본다.
  expect(body.indexOf("for update")).toBeLessThan(body.indexOf("WC060"));
  expect(body.indexOf("WC053")).toBeLessThan(body.indexOf("WC060"));
});

test("함수 시그니처와 권한은 그대로다(같은 인자로 대체만 하고 권한문을 다시 쓰지 않는다)", () => {
  expect(sql).not.toMatch(/\bgrant\b|\brevoke\b/i);
  expect(sql).not.toMatch(/drop function/i);
});
