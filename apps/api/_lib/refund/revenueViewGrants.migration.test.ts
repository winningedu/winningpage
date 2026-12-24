// admin_revenue_items 권한 회귀 테스트. 뷰는 서버 키(service_role)로만 읽는다. DB 없이 문장 단위로 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function migration(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

describe("admin_revenue_items 권한", () => {
  const sql = migration("_revoke_admin_revenue_items_client_roles.sql");

  test("anon 과 authenticated 의 권한을 한 줄 문장으로 거둔다", () => {
    expect(sql).toMatch(
      /^revoke all on public\.admin_revenue_items from anon, authenticated;$/m,
    );
  });

  test("서버 키 권한은 건드리지 않고 데이터 문장이 없다", () => {
    expect(sql).not.toMatch(/^[^-\n].*service_role/m);
    expect(sql).not.toMatch(/^\s*(grant|insert|update|delete)\b/im);
  });
});
