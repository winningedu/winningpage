// 매출조정/매출취소 메뉴 등록(REV-05). 권한 화면의 메뉴 행, 라우트 키, custom 설정, 사이드바 항목을 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ADMIN_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";
import { revenueConfigs } from "@/pages/admin/configs/revenue";

const ADMIN_FILE = path.resolve(import.meta.dirname, "../../Admin.tsx");
const DATA_DIR = path.resolve(
  import.meta.dirname,
  "../../../../../../supabase/data",
);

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

  test("메뉴 행을 넣고 revenue 권한이 있는 역할에 같은 수준으로 salesAdjust 를 주며 둘 다 접근 기록을 남기는 데이터 SQL 이 있다", () => {
    const file = fs
      .readdirSync(DATA_DIR)
      .find((name) => name.endsWith("_admin_resources_sales_adjust.sql"));
    expect(file).toBeDefined();
    const sql = fs.readFileSync(path.join(DATA_DIR, file as string), "utf8");
    // 메뉴 행: admin_resources 에는 salesAdjust 한 행만 넣는다
    expect(sql).toContain("'salesAdjust', r.group_title, '매출조정/매출취소'");
    expect(sql).toMatch(/on conflict \(key\) do nothing\s+returning/);
    expect(sql.match(/insert into public\.admin_resources/g)).toHaveLength(1);
    // 역할 부여: revenue 행(none 제외)을 같은 수준으로 복사하고, 충돌이면 건드리지 않는다
    expect(
      sql.match(/insert into public\.admin_role_permissions/g),
    ).toHaveLength(1);
    expect(sql).toContain("select p.role_id, 'salesAdjust', p.level");
    expect(sql).toContain(
      "where p.resource_key = 'revenue' and p.level <> 'none'",
    );
    expect(sql).toMatch(
      /on conflict \(role_id, resource_key\) do nothing\s+returning/,
    );
    // 멤버 단위 권한은 건드리지 않는다
    expect(sql).not.toMatch(/insert into public\.admin_member_permissions/);
    // 두 변경 모두 접근 기록을 남기고, 승인자 이메일은 비워 둔다
    expect(sql.match(/insert into public\.admin_access_logs/g)).toHaveLength(2);
    expect(sql).toContain("set local app.approver_email = '';");
  });
});
