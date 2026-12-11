// 매출조정/매출취소 메뉴 등록(REV-05). 권한 화면의 메뉴 행, 라우트 키, custom 설정, 사이드바 항목을 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ADMIN_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";
import { revenueConfigs } from "@/pages/admin/configs/revenue";

const ADMIN_FILE = path.resolve(import.meta.dirname, "../../Admin.tsx");
const DATA_DIR = path.resolve(import.meta.dirname, "../../../../supabase/data");

describe("매출조정/매출취소 메뉴 등록", () => {
  test("매출/환불 관리 다음에 오는 custom 화면이다", () => {
    const at = ADMIN_SECTION_KEYS.indexOf("revenue");
    expect(ADMIN_SECTION_KEYS[at + 1]).toBe("salesAdjust");
    expect(revenueConfigs.salesAdjust).toMatchObject({
      title: "매출조정/매출취소",
      custom: true,
      customComponentKey: "salesAdjust",
    });
    const admin = fs.readFileSync(ADMIN_FILE, "utf8");
    expect(admin).toMatch(
      /label: "매출\/환불 관리" \},\s+\{ key: "salesAdjust", label: "매출조정\/매출취소" \},/,
    );
    expect(admin).toContain("salesAdjust: SalesAdjustAdmin,");
  });

  test("admin_resources 메뉴 행만 넣고 접근 기록을 남기는 데이터 SQL 이 있다", () => {
    const file = fs
      .readdirSync(DATA_DIR)
      .find((name) => name.endsWith("_admin_resources_sales_adjust.sql"));
    expect(file).toBeDefined();
    const sql = fs.readFileSync(path.join(DATA_DIR, file as string), "utf8");
    expect(sql).toContain("'salesAdjust', r.group_title, '매출조정/매출취소'");
    expect(sql).toMatch(/on conflict \(key\) do nothing\s+returning/);
    expect(sql).toContain("insert into public.admin_access_logs");
    expect(sql).not.toMatch(
      /insert into public\.admin_(role|member)_permissions/,
    );
  });
});
