// 학생이 결제한 주문의 환불 SQL 회귀 테스트(REV-02#5, REV-02#1, REV-04, REV-01-2#10).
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

describe("학부모 명의 계좌 환불은 카드 완료 경로로 마치지 못한다", () => {
  const sql = migration("_refund_parent_named_card_guard.sql");
  const previous = migration("_refund_cap_counts_manual.sql");

  function completeRefund(source: string): string {
    const start = source.indexOf(
      'CREATE OR REPLACE FUNCTION "public"."fn_complete_refund"',
    );
    return start < 0
      ? ""
      : source.slice(start, source.indexOf("$$;", start + 200) + 3);
  }

  test("fn_complete_refund 는 직전 정의에 WC156 가드 하나만 더한다", () => {
    const guard = `  -- 학부모 명의 계좌(account_parent_named)는 토스가 예금주 불일치로 돌려주지 못하므로 사람이 보내는 현금 환급으로만 마친다(REV-02#1, REV-04).
  -- 시스템이 만든 환불은 이 가드 밖이다(토스 취소가 먼저고 거절된 뒤에만 현금, WC132). 현금처리중 건의 완료는 막지 않는다.
  if v_row.account_parent_named
     and not v_row.created_by_system
     and v_row.status in ('approved', 'processing') then
    raise exception 'parent_named_account_cash_only' using errcode = 'WC156';
  end if;

`;
    const anchor = "  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다";
    const before = completeRefund(previous);
    expect(before).toContain(anchor);
    const expected = before.replace(anchor, () => guard + anchor);
    expect(completeRefund(sql)).toBe(expected);
  });
});

describe("자동 취소 실패 환불 신청은 결제한 사람의 이름으로 만든다", () => {
  const sql = migration("_auto_cancel_refund_payer.sql");
  const previous = migration("_auto_cancel_refund.sql");

  const OLD_USER = `    v_order.parent_profile_id, v_order.id, v_order.order_name, v_order.amount,`;
  const NEW_USER = `    v_order.user_id, v_order.id, v_order.order_name, v_order.amount,`;
  const OLD_BY = `    v_order.student_profile_id, v_order.parent_profile_id, v_order.parent_profile_id,`;
  const NEW_BY = `    v_order.student_profile_id, v_order.parent_profile_id, v_order.user_id,`;

  test("user_id 와 requested_by 는 결제자(orders.user_id)이고 나머지 본문은 그대로다", () => {
    const before = functionBody(previous, "fn_open_auto_cancel_refund");
    expect(before).toContain(OLD_USER);
    expect(before).toContain(OLD_BY);
    const expected = before
      .replace(OLD_USER, () => NEW_USER)
      .replace(OLD_BY, () => NEW_BY)
      .replace(
        "  -- 학부모 이름으로 만든다: requested_by = user_id = parent_profile_id 라 refund_requests_parent_auto_approve_check,\n  -- refund_requests_user_id_is_requester_check, refund_requests_requested_by_pair_check 를 지킨다.",
        () =>
          "  -- 결제한 사람 이름으로 만든다. 학부모 결제 주문은 orders.user_id 가 학부모라 지금까지와 같고, 학생 결제 주문(동의만 함)은 결제한 학생이다.\n  -- requested_by = user_id = orders.user_id 는 학부모 또는 학생이라 refund_requests_requested_by_pair_check, refund_requests_user_id_is_requester_check 를 지키고,\n  -- 승인(approved, 응답 시각 now())으로 만들어 refund_requests_parent_auto_approve_check 와 승인 짝 제약도 지킨다.",
      );
    expect(functionBody(sql, "fn_open_auto_cancel_refund")).toBe(expected);
  });

  test("서버 키만 부른다", () => {
    expect(sql).toMatch(
      /^revoke all on function public\.fn_open_auto_cancel_refund\(text, text, timestamptz, text, text, jsonb\) from public, anon, authenticated;$/m,
    );
    expect(sql).toMatch(
      /^grant execute on function public\.fn_open_auto_cancel_refund\(text, text, timestamptz, text, text, jsonb\) to service_role;$/m,
    );
  });
});

describe("학생 결제 주문의 시스템 환불 계좌 입력", () => {
  const sql = migration("_system_refund_account_payer.sql");
  const previous = migration("_system_refund_account.sql");
  const body = functionBody(sql, "fn_set_system_refund_account");

  test("결제한 학생과 학부모 모두 계좌를 넣을 수 있고 다른 사람은 WC027 이다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(
      /auth\.uid\(\) is distinct from v_row\.user_id\s+and v_row\.parent_profile_id is distinct from auth\.uid\(\)[\s\S]*?errcode = 'WC027'/,
    );
  });

  test("학생 결제 주문에서 학부모가 넣은 계좌는 학부모 명의로 표시한다", () => {
    expect(body).toMatch(
      /v_parent_named :=[\s\S]*?v_order\.user_id = v_order\.student_profile_id\s+and v_row\.parent_profile_id = auth\.uid\(\)/,
    );
    expect(body).toMatch(/account_parent_named\s+= v_parent_named/);
  });

  test("나머지 판정(WC134, WC058, WC131)은 직전 정의 그대로다", () => {
    const before = functionBody(previous, "fn_set_system_refund_account");
    for (const code of ["WC026", "WC134", "WC058", "WC131"]) {
      expect(body.split(`errcode = '${code}'`).length).toBe(
        before.split(`errcode = '${code}'`).length,
      );
    }
    expect(body).toContain(
      "perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));",
    );
  });

  test("로그인 사용자만 부른다", () => {
    expect(sql).toMatch(
      /^revoke all on function public\.fn_set_system_refund_account\(bigint, text, text, text, boolean\) from public, anon;$/m,
    );
    expect(sql).toMatch(
      /^grant execute on function public\.fn_set_system_refund_account\(bigint, text, text, text, boolean\) to authenticated, service_role;$/m,
    );
  });
});
