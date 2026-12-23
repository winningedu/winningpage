// 환불 신청 내역 목록 뷰(admin_refund_request_entries) 마이그레이션 회귀 테스트(REV-02#5).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_refund_request_entries.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

describe("admin_refund_request_entries 뷰", () => {
  test("신청 행 전체에 학생이 결제한 주문인지 표시를 더하고 호출자 권한으로 읽는다", () => {
    expect(sql).toMatch(
      /create or replace view public\.admin_refund_request_entries\s+with \(security_invoker = on\)/i,
    );
    expect(sql).toMatch(/select\s+r\.\*/i);
    expect(sql).toMatch(
      /o\.user_id = o\.student_profile_id\s+as student_paid/i,
    );
    expect(sql).toMatch(/left join public\.orders o on o\.id = r\.order_id/i);
  });

  test("데이터 문장을 두지 않고 권한을 한 줄에 하나씩 적는다", () => {
    expect(sql).not.toMatch(/\b(insert|update|delete)\b\s+(into|public|from)/i);
    expect(sql).toMatch(
      /revoke all on public\.admin_refund_request_entries from public;/i,
    );
    expect(sql).toMatch(
      /revoke all on public\.admin_refund_request_entries from anon;/i,
    );
    expect(sql).toMatch(
      /grant select on public\.admin_refund_request_entries to authenticated;/i,
    );
    expect(sql).toMatch(
      /grant select on public\.admin_refund_request_entries to service_role;/i,
    );
  });
});
