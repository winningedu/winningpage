// 늦은 승인 자동 취소 환불 마이그레이션 회귀 테스트(사용자 결정 2026-12-07).
// fn_complete_refund, fn_start_cash_refund 는 최신 정의(_refund_admin_states.sql)에 패치만 더해 다시 만든다. 원래 본문이 그대로 남았는지를 패치 표로 잠근다.
// 새 함수와 뷰는 DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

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

const sql = read("_auto_cancel_refund.sql");
const adminStates = read("_refund_admin_states.sql");
const revenueItems = read("_admin_revenue_items_payment_info.sql");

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

// 뷰 정의 하나(CREATE 부터 첫 ";\n" 까지).
function viewBody(source: string, name: string): string {
  const start = source.indexOf(`CREATE OR REPLACE VIEW "public"."${name}"`);
  if (start < 0) return "";
  return source.slice(start, source.indexOf(";\n", start) + 2);
}

function applyPatches(source: string, patches: [string, string][]): string {
  return patches.reduce((text, [from, to]) => {
    expect(text).toContain(from);
    return text.replace(from, () => to);
  }, source);
}

const COMPLETE_PATCHES: [string, string][] = [
  [
    "  if v_row.terms_version <> 'v9' then\n    select * into v_quote",
    "  -- 시스템이 만든 늦은 승인 환불(created_by_system)은 닫힌(canceled) 주문의 결제 전액이라 재견적하지 않는다. fn_refund_quote 는 paid 가 아닌 주문에 WC006 을 던진다.\n  if v_row.terms_version <> 'v9' and not v_row.created_by_system then\n    select * into v_quote",
  ],
  [
    "  if not exists (\n    select 1 from public.program_access_grants g",
    "  -- 시스템 환불의 주문은 반려, 대체로 이미 canceled 다. orders_approval_before_payment_check 가 미승인 주문의 refunded 를 막으므로 상태를 두고 끝낸다.\n  if not v_row.created_by_system and not exists (\n    select 1 from public.program_access_grants g",
  ],
  [
    "  if v_row.terms_version <> 'v9' then\n    if coalesce(v_quote.coupon_restore",
    "  if v_row.terms_version <> 'v9' and not v_row.created_by_system then\n    if coalesce(v_quote.coupon_restore",
  ],
  [
    "  v_revoke_result := public.fn_revoke_program_access_for_order(\n    v_row.order_id, v_order.user_id, 'refunded', 'refund_completed',\n    v_row.order_item_ids);",
    "  -- 시스템 환불의 늦은 결제는 이용권을 준 적이 없어(웹훅이 부여하지 않는다) 회수하지 않는다.\n  if not v_row.created_by_system then\n    v_revoke_result := public.fn_revoke_program_access_for_order(\n      v_row.order_id, v_order.user_id, 'refunded', 'refund_completed',\n      v_row.order_item_ids);\n  end if;",
  ],
];

const COMPLETE_AMOUNT_PATCH: [string, string] = [
  "  -- 재견적 가드(WC039)",
  "  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다(캐논 결정 2026-12-07). 정책 산정이나 매출조정으로 바뀐 금액은 받지 않는다.\n  if v_row.created_by_system and v_row.amount <> v_order.amount then\n    raise exception 'system_refund_amount_fixed'\n      using errcode = 'WC135',\n            detail  = format('refund_request_id=%s amount=%s orders.amount=%s', p_refund_request_id, v_row.amount, v_order.amount);\n  end if;\n\n  -- 재견적 가드(WC039)",
];

const CASH_PATCHES: [string, string][] = [
  [
    "  -- 돈이 사람 손으로 나가기 전에",
    "  -- 시스템이 만든 늦은 승인 환불은 결제수단(카드, 간편결제, 계좌이체, 가상계좌)과 상관없이 토스 취소로 돌려준다. 가상계좌는 학부모가 넣은\n  -- 환불계좌로 토스가 돌려준다(REV-01-2#7). 토스가 더는 취소할 수 없다고 답한 건(card_cancel_refused_at, complete-refund 가 남긴다)만\n  -- 현금 환급한다(카드가맹점 표준약관 제5조 ⑦, 사용자 결정 2026-12-07).\n  if v_row.created_by_system\n     and v_row.card_cancel_refused_at is null then\n    raise exception 'card_cancel_still_possible' using errcode = 'WC132';\n  end if;\n\n  -- 돈이 사람 손으로 나가기 전에",
  ],
  [
    "  if v_row.terms_version <> 'v9' then",
    "  if v_row.terms_version <> 'v9' and not v_row.created_by_system then",
  ],
];

const CASH_AMOUNT_PATCH: [string, string] = [
  "  -- 돈이 사람 손으로 나가기 전에",
  "  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다(캐논 결정 2026-12-07). 정책 산정이나 매출조정으로 바뀐 금액은 받지 않는다.\n  if v_row.created_by_system and v_row.amount <> v_order.amount then\n    raise exception 'system_refund_amount_fixed'\n      using errcode = 'WC135',\n            detail  = format('refund_request_id=%s amount=%s orders.amount=%s', p_refund_request_id, v_row.amount, v_order.amount);\n  end if;\n\n  -- 돈이 사람 손으로 나가기 전에",
];

const REQUOTE_PATCHES: [string, string][] = [
  [
    "  -- Ver9 행은 재산정 금지",
    "  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이라 재산정하지 않는다(캐논 결정 2026-12-07).\n  if v_row.created_by_system then\n    raise exception 'system_refund_amount_fixed' using errcode = 'WC135';\n  end if;\n\n  -- Ver9 행은 재산정 금지",
  ],
];

const LEDGER_PATCHES: [string, string][] = [
  [
    `    "handler"."name" AS "processed_by_name",`,
    `        CASE
            WHEN ("r"."created_by_system" AND ("r"."processed_by" IS NULL)) THEN '시스템'::"text"
            ELSE "handler"."name"
        END AS "processed_by_name",`,
  ],
];

const REVENUE_PATCHES: [string, string][] = [
  [
    `  WHERE ("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"]));`,
    `  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));`,
  ],
];

test("refund_requests 에 시스템 생성 표시와 카드 취소 불가 시각 컬럼을 더한다", () => {
  expect(sql).toMatch(
    /alter table public\.refund_requests\s+add column created_by_system boolean not null default false;/i,
  );
  expect(sql).toMatch(
    /alter table public\.refund_requests\s+add column card_cancel_refused_at timestamptz;/i,
  );
});

test("fn_complete_refund 는 최신 본문에 시스템 환불 분기만 더해 다시 만든다", () => {
  const old = functionBody(adminStates, "fn_complete_refund");
  expect(old).not.toBe("");
  expect(functionBody(sql, "fn_complete_refund")).toBe(
    applyPatches(old, [...COMPLETE_PATCHES, COMPLETE_AMOUNT_PATCH]),
  );
});

test("fn_start_cash_refund 는 최신 본문에 시스템 환불 분기와 WC132 만 더해 다시 만든다", () => {
  const old = functionBody(adminStates, "fn_start_cash_refund");
  expect(old).not.toBe("");
  expect(functionBody(sql, "fn_start_cash_refund")).toBe(
    applyPatches(old, [...CASH_PATCHES, CASH_AMOUNT_PATCH]),
  );
});

test("fn_admin_requote_refund 는 최신 본문에 시스템 환불 재산정 거부(WC135)만 더해 다시 만든다", () => {
  const old = functionBody(adminStates, "fn_admin_requote_refund");
  expect(old).not.toBe("");
  expect(functionBody(sql, "fn_admin_requote_refund")).toBe(
    applyPatches(old, REQUOTE_PATCHES),
  );
});

test("환불 처리 대장은 처리자 없는 시스템 행만 시스템으로 보이고 나머지는 그대로다", () => {
  const old = viewBody(adminStates, "admin_refund_ledger");
  expect(old).not.toBe("");
  expect(viewBody(sql, "admin_refund_ledger")).toBe(
    applyPatches(old, LEDGER_PATCHES),
  );
});

test("매출 항목은 시스템 환불이 걸린 닫힌 주문의 결제도 싣고 나머지 줄은 그대로다", () => {
  const old = viewBody(revenueItems, "admin_revenue_items");
  expect(old).not.toBe("");
  expect(viewBody(sql, "admin_revenue_items")).toBe(
    applyPatches(old, REVENUE_PATCHES),
  );
});

test("시스템 환불 신청은 학부모 명의, 승인, 주문 전액이고 주문당 하나를 다시 쓴다", () => {
  const body = functionBody(sql, "fn_open_auto_cancel_refund");
  expect(body).toMatch(/security definer/i);
  expect(body).toMatch(
    /pg_advisory_xact_lock\(hashtextextended\(p_order_id, 100\)\)/,
  );
  expect(body).toMatch(/for update/);
  expect(body).toMatch(/approval_status not in \('rejected', 'superseded'\)/);
  expect(body).toMatch(/v_order\.parent_profile_id, v_order\.id/);
  expect(body).toMatch(/'approved', now\(\)/);
  expect(body).toMatch(/r\.created_by_system/);
  expect(body).not.toMatch(/tossCode/);
  // 환불처리(complete-refund)가 토스를 부를 결제 키를 채운다.
  expect(body).toMatch(/payment_key = coalesce\(payment_key, p_payment_key\)/);
});

test("시스템 환불 완료는 이용권 회수를 부르지 않는다(늦은 결제는 이용권을 준 적이 없다)", () => {
  const body = functionBody(sql, "fn_complete_refund");
  expect(body).toMatch(
    /if not v_row\.created_by_system then\n\s+v_revoke_result := public\.fn_revoke_program_access_for_order\(/,
  );
});

test("자동 취소 성공은 주문 기록과 처리완료 카드취소 행을 한 함수에서 남긴다", () => {
  const body = functionBody(sql, "fn_record_auto_cancel");
  expect(body).toMatch(/security definer/i);
  expect(body).toMatch(/status\s+= 'canceled'/);
  expect(body).toMatch(/'completed', '카드취소', p_cancel/);
  expect(body).toMatch(/v_order\.raw \? 'auto_cancel'/);
});

// 같은 주문을 두 번 돌려주지 않는다: 자동 취소 성공은 열린 시스템 신청을 닫고, 이미 돌려준 금액이 있으면 거부한다(보안 검토 2026-12-07).
test("자동 취소 성공은 열린 시스템 신청을 토스 취소로 완료 처리하고 새 행을 넣지 않는다", () => {
  const body = functionBody(sql, "fn_record_auto_cancel");
  const open = body.indexOf("r.status in ('approved', 'processing')");
  expect(open).toBeGreaterThan(body.indexOf("pg_advisory_xact_lock"));
  expect(body).toMatch(
    /perform set_config\('winning\.refund_completing', v_open\.id::text, true\);/,
  );
  expect(body).toMatch(
    /update public\.refund_requests\s+set status\s+= 'completed',[\s\S]*toss_cancel\s+= p_cancel,[\s\S]*where id = v_open\.id/,
  );
  // 열린 신청을 닫으면 insert 전에 돌아간다.
  expect(body.indexOf("return v_row;", open)).toBeLessThan(
    body.indexOf("insert into public.refund_requests"),
  );
});

test("자동 취소 성공은 이미 완료나 현금처리중인 환불이 있으면 WC037 로 거부한다", () => {
  const body = functionBody(sql, "fn_record_auto_cancel");
  expect(body).toMatch(
    /r\.status in \('completed', 'cash_pending'\)[\s\S]*errcode = 'WC037'/,
  );
  expect(body.indexOf("errcode = 'WC037'")).toBeLessThan(
    body.indexOf("update public.orders"),
  );
});

test("자동 취소가 기록된 주문에는 시스템 환불 신청을 열지 않는다", () => {
  const body = functionBody(sql, "fn_open_auto_cancel_refund");
  const guard = body.indexOf("v_order.raw ? 'auto_cancel'");
  expect(guard).toBeGreaterThan(body.indexOf("for update"));
  expect(guard).toBeLessThan(body.indexOf("update public.orders"));
});

test("새 함수는 service_role 만 부른다(한 문장 한 줄)", () => {
  for (const sig of [
    "fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb)",
    "fn_record_auto_cancel(text, timestamptz, text, jsonb, jsonb)",
  ]) {
    const escaped = sig.replace(/[()]/g, "\\$&");
    expect(sql).toMatch(
      new RegExp(
        `^revoke all on function public\\.${escaped} from public, anon, authenticated;$`,
        "m",
      ),
    );
    expect(sql).toMatch(
      new RegExp(
        `^grant execute on function public\\.${escaped} to service_role;$`,
        "m",
      ),
    );
  }
});

// 서버만 쓰는 두 컬럼(card_cancel_refused_at, created_by_system)은 관리자 토큰의 직접 UPDATE(RLS refund_requests_admin_update_all)로 바꾸지 못한다(보안 검토 2026-12-07, 조정자 결정 b).
// 표 권한은 그대로 두고 BEFORE UPDATE 트리거가 막는다. 판정은 current_user 다: PostgREST 는 JWT 역할로 SET ROLE 하므로 관리자 토큰은 authenticated,
// 서버 키는 service_role 이고, SECURITY DEFINER 함수 안에서는 소유자(postgres)다. auth.role() 은 JWT 값이라 definer 함수 안에서도 authenticated 로 남아 가르지 못한다.
test("서버 전용 컬럼은 anon, authenticated 의 UPDATE 로 바꿀 수 없다(WC136)", () => {
  const body = functionBody(sql, "fn_refund_requests_guard_server_columns");
  expect(body).not.toBe("");
  expect(body).not.toMatch(/security definer/i);
  expect(body).toMatch(
    /new\.card_cancel_refused_at is distinct from old\.card_cancel_refused_at/,
  );
  expect(body).toMatch(
    /new\.created_by_system is distinct from old\.created_by_system/,
  );
  expect(body).toMatch(/current_user in \('anon', 'authenticated'\)/);
  expect(body).toMatch(/errcode = 'WC136'/);
  expect(sql).toMatch(
    /^create or replace trigger trg_refund_requests_guard_server_columns before update of card_cancel_refused_at, created_by_system on public\.refund_requests for each row execute function public\.fn_refund_requests_guard_server_columns\(\);$/m,
  );
  expect(sql).toMatch(
    /^revoke all on function public\.fn_refund_requests_guard_server_columns\(\) from public, anon, authenticated;$/m,
  );
});
