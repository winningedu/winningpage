// 「위닝 세특 DB」(준비 중) 메뉴 제거의 회귀 테스트.
// 사이트가 생활기록부를 다룬다고 읽히는 메뉴라 내렸다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

import { ADMIN_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const KEY = "winningSetukDb";
const LABEL = "위닝 세특 DB";

test("메뉴와 권한 키 목록에 없다", () => {
  expect(ADMIN_SECTION_KEYS as readonly string[]).not.toContain(KEY);
});

test("사이드바와 CONFIGS 에 키와 라벨이 없다", () => {
  for (const rel of [
    "apps/web/src/pages/Admin.tsx",
    "apps/web/src/pages/admin/configs/winning.ts",
  ]) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    expect(src, `${rel} 에 ${KEY} 가 남아 있다`).not.toContain(KEY);
    expect(src, `${rel} 에 "${LABEL}" 라벨이 남아 있다`).not.toContain(LABEL);
  }
});
