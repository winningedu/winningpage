// 학생이 결제한 주문의 환불 SQL 회귀 테스트(REV-02#5, REV-02#1, REV-04, REV-01-2#10).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
);

function migration(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

// 함수 정의 하나(CREATE 부터 $$; 까지).
function functionBody(sql: string, name: string): string {
  const start = sql.search(
    new RegExp(
      `create or replace function (?:"public"\\.|public\\.)"?${name}"?\\(`,
      "i",
    ),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("$$", start) + 2) + 3);
}

describe("학생 결제 7일 안 청약철회 신청의 관리자 반려", () => {
  const sql = migration("_student_refund_reject.sql");
  const body = functionBody(sql, "fn_admin_transition_refund");

  test("학부모 승인 대기 중인 학생 신청은 접수 상태에서 승인 없이 반려할 수 있다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(/v_row\.status = 'requested'/);
    expect(body).toMatch(/v_row\.approval_status = 'requested'/);
    expect(body).toMatch(/v_row\.requested_by = v_row\.student_profile_id/);
    expect(body).toMatch(/v_row\.within_withdrawal/);
    expect(body).toMatch(/v_order\.user_id = v_order\.student_profile_id/);
  });

  test("그 밖의 전이는 지금 규칙(출발 상태 WC036, 승인 전 approve WC035)을 지킨다", () => {
    expect(body).toMatch(/errcode = 'WC036'/);
    expect(body).toMatch(
      /p_action = 'approve' and v_row\.approval_status <> 'approved'[\s\S]*?errcode = 'WC035'/,
    );
  });

  test("반려해도 학부모 승인 축은 건드리지 않아 승인 짝 제약을 지킨다", () => {
    const update = body.slice(body.indexOf("update public.refund_requests"));
    expect(update).toMatch(/status\s+= v_to/);
    expect(update).toMatch(/reject_reason = /);
    expect(update).not.toMatch(/approval_status\s+=/);
    expect(update).not.toMatch(/approval_reject_reason/);
  });
});

describe("반려된 신청에 학부모가 응답하지 못한다", () => {
  const sql = migration("_refund_respond_rejected.sql");
  const body = functionBody(sql, "fn_respond_refund");

  test("status 가 rejected 면 승인, 반려 모두 WC155 로 막고 응답 상태 확인(WC028) 앞에서 본다", () => {
    expect(body).not.toBe("");
    const guard = body.search(/v_row\.status = 'rejected'/);
    expect(guard).toBeGreaterThan(0);
    expect(body.slice(guard)).toMatch(/^[\s\S]*?errcode = 'WC155'/);
    expect(body).toContain("이미 반려된 신청입니다.");
    expect(guard).toBeLessThan(body.indexOf("errcode = 'WC028'"));
  });

  test("서명, 권한은 그대로다", () => {
    expect(sql).toMatch(
      /^revoke all on function public\.fn_respond_refund\(bigint, boolean, text, text, text, text, boolean\) from public, anon;$/m,
    );
    expect(sql).toMatch(
      /^grant execute on function public\.fn_respond_refund\(bigint, boolean, text, text, text, text, boolean\) to authenticated, service_role;$/m,
    );
  });
});
