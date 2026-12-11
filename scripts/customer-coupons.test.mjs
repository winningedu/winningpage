// CPN-01#6.5: 고객사 쿠폰 3종은 정본(CPN-쿠폰-관리 74줄, 473줄)을 따른다. 데이터 파일의 값을 읽어 고정한다(DB에 쓰지 않는다).
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const sql = readFileSync(
  new URL(
    "../supabase/data/20261212022500_customer_coupons.sql",
    import.meta.url,
  ),
  "utf8",
);

/** 데이터 파일의 insert 값 행을 slug 기준으로 읽는다. */
function insertedRows() {
  const block = sql.slice(
    sql.indexOf("insert into public.coupons"),
    sql.indexOf("on conflict (slug) do nothing"),
  );
  return [
    ...block.matchAll(
      /\('([\w-]+)',\s*'([^']+)',\s*'(\w+)',\s*(\d+),\s*(\d+),\s*'(\w+)',\s*(\w+),\s*(\w+)\)/g,
    ),
  ].map(
    ([, slug, title, discountType, amount, minAmount, grantType, maxUses]) => ({
      slug,
      title,
      discountType,
      amount: Number(amount),
      minAmount: Number(minAmount),
      grantType,
      maxUsesPerUser: maxUses === "null" ? null : Number(maxUses),
    }),
  );
}

test("CPN-01#6.5 고객사 쿠폰 3종의 할인액과 최소 결제액이 정본과 같다", () => {
  expect(insertedRows()).toEqual([
    {
      slug: "signup-2000",
      title: "회원가입 축하 쿠폰",
      discountType: "amount",
      amount: 2000,
      minAmount: 0,
      grantType: "granted",
      maxUsesPerUser: 1,
    },
    {
      slug: "over40k-3000",
      title: "4만원 이상 결제 시 3,000원 할인",
      discountType: "amount",
      amount: 3000,
      minAmount: 40000,
      grantType: "auto",
      maxUsesPerUser: null,
    },
    {
      slug: "over100k-5000",
      title: "10만원 이상 결제 시 5,000원 할인",
      discountType: "amount",
      amount: 5000,
      minAmount: 100000,
      grantType: "auto",
      maxUsesPerUser: null,
    },
  ]);
});

test("CPN-01#6.5 가드가 정본과 다른 행을 raise 하고 같은 트랜잭션 안에서 걸린다", () => {
  const guardStart = sql.indexOf("do $$");
  const guardEnd = sql.indexOf("$$;", guardStart);
  expect(guardStart).toBeGreaterThan(sql.indexOf("on conflict (slug)"));
  expect(guardEnd).toBeLessThan(sql.lastIndexOf("commit;"));
  const guard = sql.slice(guardStart, guardEnd);
  expect(guard).toContain("raise exception");
  for (const condition of [
    "c.discount_type is distinct from 'amount'",
    "c.discount_amount is distinct from v.amount",
    "c.min_amount is distinct from v.min_amount",
    "c.stackable",
    "not c.is_active",
    "c.valid_until is not null",
    "c.ended_at is not null",
  ]) {
    expect(guard).toContain(condition);
  }
  expect(sql.match(/^begin;$/gm)).toHaveLength(1);
});

test("CPN-01#6.5 회원가입 쿠폰의 9월 30일을 종료일로 넣지 않고 uuid를 박지 않는다", () => {
  const insert = sql.slice(
    sql.indexOf("insert into public.coupons"),
    sql.indexOf("on conflict (slug) do nothing"),
  );
  expect(insert).not.toMatch(/valid_until|ended_at|valid_days|stackable/);
  expect(sql).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/);
  expect(sql).not.toMatch(/\bupdate\s+public\.coupons|\bdelete\s+from/i);
});
