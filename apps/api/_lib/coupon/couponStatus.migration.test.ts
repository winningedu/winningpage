// 쿠폰 임시저장(CPN-01#8.5)과 강제 종료(CPN-01#14) 칸을 더하는 마이그레이션 회귀 테스트.
// 임시저장과 종료한 쿠폰은 is_active 가 꺼져 있어야 해서, 기존 판정 함수와 공개 정책이 고객에게서 그대로 막는다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);
const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_coupon_draft_ended.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

test("coupons 에 임시저장 여부와 종료 시각 칸을 더한다", () => {
  expect(sql).toMatch(/add column is_draft boolean not null default false/i);
  expect(sql).toMatch(/add column ended_at timestamp with time zone/i);
});

test("임시저장 쿠폰과 종료한 쿠폰은 켜진 상태가 될 수 없다", () => {
  expect(sql).toMatch(
    /coupons_draft_inactive_check\s+check \(not \(is_draft and is_active\)\)/i,
  );
  expect(sql).toMatch(
    /coupons_ended_inactive_check\s+check \(ended_at is null or not is_active\)/i,
  );
});
