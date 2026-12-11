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
      /\('([\w-]+)',\s*'([^']+)',\s*'(\w+)',\s*(\d+),\s*(\d+),\s*'(\w+)',\s*(\w+)\)/g,
    ),
  ].map(([, slug, title, discountType, amount, minAmount, grantType]) => ({
    slug,
    title,
    discountType,
    amount: Number(amount),
    minAmount: Number(minAmount),
    grantType,
  }));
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
    },
    {
      slug: "over40k-3000",
      title: "4만원 이상 결제 시 3,000원 할인",
      discountType: "amount",
      amount: 3000,
      minAmount: 40000,
      grantType: "auto",
    },
    {
      slug: "over100k-5000",
      title: "10만원 이상 결제 시 5,000원 할인",
      discountType: "amount",
      amount: 5000,
      minAmount: 100000,
      grantType: "auto",
    },
  ]);
});
