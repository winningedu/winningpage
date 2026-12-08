// 수동처리 환불(manual_refunds) 마이그레이션 회귀 테스트.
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

describe("manual_refunds 표", () => {
  const sql = migration("_manual_refunds_table.sql");

  test("환불 한 건의 칸을 DESIGN 대로 갖는다", () => {
    expect(sql).toMatch(/create table public\.manual_refunds \(/);
    for (const column of [
      "id bigint generated always as identity primary key",
      "order_id text not null references public.orders (id)",
      "payer_user_id uuid not null references public.profiles (id)",
      "amount integer not null",
      "reason text not null",
      "request_date date not null",
      "refund_kind text not null",
      "refund_method text not null",
      "status text not null",
      "order_item_ids bigint[]",
      "adjusted boolean not null",
      "refund_bank text",
      "refund_account text",
      "refund_holder text",
      "account_parent_named boolean not null",
      "toss_cancel jsonb",
      "transfer_proof text",
      "window_key text not null",
      "request_fingerprint text not null",
      "processed_by uuid",
      "created_at timestamp with time zone not null default now()",
      "cash_pending_at timestamp with time zone",
      "completed_at timestamp with time zone",
    ]) {
      expect(sql).toContain(column);
    }
  });

  test("금액, 사유 길이, 종류, 방법, 상태를 검사로 묶는다", () => {
    expect(sql).toContain("check (amount > 0)");
    expect(sql).toContain("char_length(reason) between 1 and 200");
    expect(sql).toContain(
      "check (refund_kind in ('general', 'legal_guardian_cancel'))",
    );
    expect(sql).toContain("check (refund_method in ('카드취소', '계좌이체'))");
    expect(sql).toContain(
      "check (status in ('processing', 'completed', 'cash_pending', 'failed'))",
    );
    expect(sql).toContain("cardinality(order_item_ids) > 0");
  });

  test("창 키는 유일하고 주문별 조회 색인이 있다", () => {
    expect(sql).toContain(
      "constraint manual_refunds_window_key_key unique (window_key)",
    );
    expect(sql).toMatch(
      /create index manual_refunds_order_idx on public\.manual_refunds \(order_id\);/,
    );
  });

  test("RLS 를 켜고 관리자 조회만 열며 쓰기는 서버 함수로만 한다", () => {
    expect(sql).toContain(
      "alter table public.manual_refunds enable row level security;",
    );
    expect(sql).toMatch(
      /create policy manual_refunds_admin_select on public\.manual_refunds for select to authenticated using \(public\.is_admin\(\)\);/,
    );
    expect(sql).toContain(
      "revoke all on table public.manual_refunds from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant select on table public.manual_refunds to authenticated;",
    );
    expect(sql).toContain(
      "grant all on table public.manual_refunds to service_role;",
    );
    expect(sql).toMatch(
      /create or replace trigger trg_qa_admin_write_block before insert or delete or update on public\.manual_refunds for each statement execute function public\.fn_block_qa_admin_write\(\);/,
    );
  });
});
