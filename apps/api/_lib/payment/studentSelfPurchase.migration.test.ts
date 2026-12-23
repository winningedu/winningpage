// 학생 본인 결제 마이그레이션 회귀 테스트(decisions (1)-2, (2)-1, (2)-5, (2)-6).
// 함수는 통째로 다시 만들어지므로 직전 본문이 그대로 남았는지를 패치 표로 잠근다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function read(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

const sql = read("_student_self_purchase.sql");

// 함수 정의 하나(CREATE 부터 $$; 까지).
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
    source.indexOf("$$;", source.indexOf("$$", start) + 2) + 3,
  );
}

const CHANGED: [string, string, [string, string][]][] = [
  [
    "fn_request_enrollment",
    "_utc_drop_legacy_kst.sql",
    [
      [
        `  if p_student_profile_id is null or p_parent_profile_id is null then`,
        `  -- p_parent_profile_id 가 null 이면 학생 본인 결제다(decisions (1)-2, (2)-1).
  if p_student_profile_id is null then`,
      ],
      [
        `  if not public.fn_is_linked_pair(p_student_profile_id, p_parent_profile_id) then`,
        `  -- 학생 본인 결제는 학부모 연결과 동의 없이 만 14세 이상만 한다.
  if p_parent_profile_id is null then
    if not public.fn_student_can_pay_alone(p_student_profile_id) then
      raise exception 'student_cannot_pay_alone' using errcode = 'WC044';
    end if;
  elsif not public.fn_is_linked_pair(p_student_profile_id, p_parent_profile_id) then`,
      ],
      [
        `     list_amount, discount_amount, amount, customer_email)
  values
    (p_order_id, p_parent_profile_id, p_student_profile_id, p_parent_profile_id,
     'pending', p_order_name, p_list_amount, v_discount_amount, v_amount, p_customer_email);`,
        `     list_amount, discount_amount, amount, customer_email,
     approval_method, approval_status, responded_at)
  values
    (p_order_id, coalesce(p_parent_profile_id, p_student_profile_id), p_student_profile_id, p_parent_profile_id,
     'pending', p_order_name, p_list_amount, v_discount_amount, v_amount, p_customer_email,
     case when p_parent_profile_id is null then 'self' else 'parent_pays' end,
     case when p_parent_profile_id is null then 'approved' else 'requested' end,
     case when p_parent_profile_id is null then now() end);`,
      ],
    ],
  ],
  [
    "fn_claim_order_payment",
    "_payment_started_marker.sql",
    [
      [
        `동의만 함 주문은 학생만, 그 밖의 주문은`,
        `동의만 함 주문과 학생 본인 주문은 학생만, 그 밖의 주문은`,
      ],
      [
        `or (v_order.approval_method = 'consent_only') <>`,
        `or (v_order.approval_method in ('consent_only', 'self')) <>`,
      ],
    ],
  ],
  [
    "fn_request_refund",
    "_refund_parent_named_account.sql",
    [
      [
        `  if v_caller = v_order.parent_profile_id then`,
        `  -- 학생 본인 주문은 결제자인 학생의 신청이 즉시 승인이다(decisions (2)-5).
  if v_caller = v_order.parent_profile_id
     or (v_order.approval_method = 'self' and v_caller = v_order.user_id) then`,
      ],
    ],
  ],
  [
    "fn_set_system_refund_account",
    "_system_refund_account_payer.sql",
    [
      [
        `and v_row.parent_profile_id = auth.uid());`,
        `and coalesce(v_row.parent_profile_id = auth.uid(), false));`,
      ],
    ],
  ],
  [
    "fn_manual_refund_context",
    "_manual_refund_context_admin_can_payer.sql",
    [
      [
        `v_student_paid := v_order.approval_method = 'consent_only';`,
        `v_student_paid := v_order.approval_method in ('consent_only', 'self');`,
      ],
    ],
  ],
  [
    "fn_manual_refund_reserve",
    "_manual_refund_reserve_admin_can.sql",
    [
      [
        `  if v_order.approval_method = 'consent_only' then`,
        `  if v_order.approval_method in ('consent_only', 'self') then`,
      ],
    ],
  ],
];

describe("student_self_purchase 마이그레이션", () => {
  test.each(CHANGED)(
    "%s 는 직전 본문에서 본인 결제 부분만 바뀐다",
    (name, suffix, patches) => {
      const expected = patches.reduce(
        (text, [from, to]) => {
          expect(text).toContain(from);
          return text.replace(from, () => to);
        },
        functionBody(read(suffix), name),
      );

      // 옛 본문 주석의 긴 줄표는 새 파일에 쓸 수 없어 쉼표로 바뀐다.
      expect(functionBody(sql, name)).toBe(
        expected.replace(/ ?\u2014 ?/g, ", "),
      );
    },
  );

  test("fn_consent_enrollment 는 새 동의를 WC162 로만 거절한다", () => {
    const body = functionBody(sql, "fn_consent_enrollment");

    expect(body).toContain("using errcode = 'WC162';");
    expect(body).not.toContain("update public.orders");
  });

  test("본인 주문은 학부모 없이 학생이 결제자인 모양만 허용한다", () => {
    expect(sql).toContain(
      "alter table public.orders alter column parent_profile_id drop not null;",
    );
    expect(sql).toContain(
      "alter table public.refund_requests alter column parent_profile_id drop not null;",
    );
    expect(sql).toContain(
      "check (approval_method in ('consent_only', 'parent_pays', 'self'));",
    );
    expect(sql).toContain(
      "check ((approval_method = 'self') = (parent_profile_id is null));",
    );
    expect(sql).toContain(
      "(approval_method = 'self' and user_id = student_profile_id)",
    );
  });
});
