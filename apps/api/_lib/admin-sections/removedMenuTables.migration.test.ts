// 없앤 관리자 메뉴의 DB 객체가 스키마에 남아 있지 않은지 본다. database.types.ts 는 마이그레이션을 적용한 로컬 DB 에서 만든다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const types = fs.readFileSync(
  path.resolve(
    import.meta.dirname,
    "../../../../packages/core/db/database.types.ts",
  ),
  "utf8",
);

test("REV-01#1.10: 구 메뉴 수강 신청 내역의 목록 뷰 admin_enrollment_entries 가 없다", () => {
  expect(types).not.toMatch(/^\s+admin_enrollment_entries: \{$/m);
});

test("REV-03#1.4: 환불 수기 대장 테이블 refunds 가 없다", () => {
  expect(types).not.toMatch(/^\s+refunds: \{$/m);
});

test("수동 환불 manual_refunds 와 오프라인 장부 enrollments 는 남는다", () => {
  expect(types).toMatch(/^\s+manual_refunds: \{$/m);
  expect(types).toMatch(/^\s+enrollments: \{$/m);
});
