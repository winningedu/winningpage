// 관리자 라우트 규칙 가드: apps/api/_routes/admin/** 와 apps/api/_routes/goal/admin/** 의 모든 라우트는
// Hono 앱 파일이고, admin() 호출마다 permission 을 가져야 한다.
// 권한 없는 관리자 라우트가 끼어들면 감사 행(쓰기와 조회)도 남지 않으므로(admin() 이 permission 이 있을 때만 남긴다) 여기서 막는다.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";

const ROUTES_DIR = new URL(".", import.meta.url).pathname;
const SCAN_DIRS = ["admin", "goal/admin"];

// 규칙 밖에 두는 라우트와 그 이유.
const ALLOWLIST: Record<string, string> = {
  "admin/me.ts":
    "호출자 자신의 권한 맵을 읽고(permission none) 관리자가 되기 전에 활성화한다(auth user)",
};

/**
 * Hono 앱 파일(.createApp())의 admin({ ... }) 마다 permission 이 있는지 보고, 어긋난 점을 돌려준다. 메서드 라우트마다 첫 미들웨어가 메뉴 권한을 거는
 * admin() 인지(허용 목록 경로 제외)는 라우트 표 가드(apps/api/_routes/app.test.ts)가 실제 앱에서 본다.
 */
function checkAdminRouteSource(source: string): string[] {
  if (/\.createApp\(\)|create(Admin|Root)App\(\)/.test(source)) {
    return source
      .split("admin({")
      .slice(1)
      .flatMap((chunk, index) =>
        !/permission:/.test(chunk)
          ? [`admin #${index + 1}: permission 이 없다`]
          : /permission:\s*"none"/.test(chunk)
            ? [
                `admin #${index + 1}: permission "none" 은 허용 목록의 파일만 쓴다`,
              ]
            : [],
      );
  }
  return ["Hono 앱 파일이 아니다"];
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    if (!entry.name.endsWith(".ts")) return [];
    if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".testkit.ts")) {
      return [];
    }
    return [path];
  });
}

// 자동 감사 행을 끄거나 동작을 바꾼 라우트. 나머지 라우트는 메서드 기본값(GET view, POST create, PATCH, PUT update, DELETE delete)을 쓴다.
const AUDIT_OFF = "audit: false";
const AUDIT_EXPECTATIONS: Record<string, string> = {
  "admin/access-logs.ts": AUDIT_OFF,
  // member-purge, school-admin, move-student 는 각자 audit 행을 직접 남긴다.
  "admin/tenants-purge.ts": AUDIT_OFF,
  "admin/tenants-school-admins.ts": AUDIT_OFF,
  "admin/tenants-students.ts": AUDIT_OFF,
  // 쓰기는 DB 함수가 감사 행을 남겨 끄고, 원본 휴대폰 열람(GET /:id/contact)은 마스킹 해제로 남긴다.
  "admin/premium-designations.ts": 'audit: { action: "unmask" }',
  // 올리기 주소는 바뀌는 것이 없고 올리기 완료는 DB 함수가 감사 행을 남겨 끈다. 나머지는 메서드 기본값이다.
  "admin/premium-materials.ts": AUDIT_OFF,
  // 발급 회수, 사용 이력 무효화 둘 다 기존 행을 바꾼다.
  "admin/coupons.ts": 'audit: { action: "update" }',
  // 검토 완료(POST /:key/:id/reviewed)만 기존 행을 바꾸는 수정으로 남긴다.
  // 같은 파일의 contact(unmask)와 가린 섹션 export(download)도 audit 을 쓴다.
  "admin/sections.ts": 'audit: { action: "update" }',
  "admin/growth-recover.ts": 'audit: { action: "update" }',
  "admin/inquiry-recover.ts": 'audit: { action: "update" }',
  "admin/selfeval-recover.ts": 'audit: { action: "update" }',
  "goal/admin/reset-student.ts": 'audit: { action: "update" }',
  "admin/knowledge-search.ts": 'audit: { action: "view" }',
  "admin/knowledge-dedupe.ts": 'audit: { action: "view" }',
  "admin/uploads-preview.ts": 'audit: { action: "view" }',
  "admin/mentor-applications-detail.ts": 'audit: { action: "view" }',
  // 회원 내려받기(A5)와 마스킹 해제(A4).
  "admin/members.ts": 'audit: { action: "download" }',
  "admin/members-detail.ts": 'audit: { action: "unmask" }',
  // 멘토 신청 내려받기(A5). 상세 파일의 contact(unmask)는 위의 mentor-applications-detail 항목 파일에 함께 있다.
  "admin/mentor-applications.ts": 'audit: { action: "download" }',
  // 매출 상세의 가리지 않은 번호 열람(GET /items/:id)은 마스킹 해제로 남긴다(REV-01#16.3).
  "admin/revenue.ts": 'audit: { action: "unmask" }',
  // 현금 환불 완료 대기의 전체 계좌번호 조회와 내려받기도 마스킹 해제다(REV-01-2#8).
  "admin/refund-requests.ts": 'audit: { action: "unmask" }',
};

describe("checkAdminRouteSource", () => {
  const good = `
    // admin() 을 설명하는 주석
    const app = adminFactory.createApp();
    const guard = admin({ permission: { key: "members" }, logLabel: "[x]" });
  `;

  test("permission 이 있으면 통과한다", () => {
    expect(checkAdminRouteSource(good)).toEqual([]);
  });

  test("permission 이 없으면 실패한다", () => {
    const bad = good.replace('permission: { key: "members" }, ', "");
    expect(checkAdminRouteSource(bad)).toHaveLength(1);
  });

  test("Hono 앱 파일이 아니면 실패한다", () => {
    expect(
      checkAdminRouteSource("export default function handler() {}"),
    ).toHaveLength(1);
  });

  test('Hono 앱 파일의 permission: "none" 은 실패한다', () => {
    const hono = `
      const app = adminFactory.createApp();
      const own = admin({ permission: "none", logLabel: "[x]" });
    `;
    expect(checkAdminRouteSource(hono)).toEqual([
      'admin #1: permission "none" 은 허용 목록의 파일만 쓴다',
    ]);
  });

  test("Hono 앱 파일의 메뉴 키 permission 은 통과한다", () => {
    const hono = `
      const app = adminFactory.createApp();
      const guard = admin({ permission: { key: "coupons" }, logLabel: "[x]" });
    `;
    expect(checkAdminRouteSource(hono)).toEqual([]);
  });

  test("호출이 둘이면 하나라도 어긋날 때 실패한다", () => {
    expect(
      checkAdminRouteSource(good + good.replace("permission:", "perm:")),
    ).toHaveLength(1);
  });
});

describe("관리자 라우트 규칙", () => {
  const files = SCAN_DIRS.flatMap((dir) => routeFiles(join(ROUTES_DIR, dir)));

  test("라우트 파일을 찾는다", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  test("허용 목록의 파일은 실제로 있다", () => {
    const names = files.map((file) => relative(ROUTES_DIR, file));
    for (const name of Object.keys(ALLOWLIST)) expect(names).toContain(name);
  });

  test.each(files.map((file) => [relative(ROUTES_DIR, file), file]))(
    "%s",
    (name, file) => {
      if (name !== undefined && name in ALLOWLIST) return;
      expect(
        checkAdminRouteSource(readFileSync(file as string, "utf8")),
      ).toEqual([]);
    },
  );
});

describe("감사 옵션", () => {
  test.each(Object.entries(AUDIT_EXPECTATIONS))(
    "%s 는 %s",
    (name, expected) => {
      const source = readFileSync(join(ROUTES_DIR, name), "utf8");
      expect(source).toContain(expected);
    },
  );

  test("표에 없는 라우트는 audit 옵션을 쓰지 않는다", () => {
    const files = SCAN_DIRS.flatMap((dir) => routeFiles(join(ROUTES_DIR, dir)));
    for (const file of files) {
      const name = relative(ROUTES_DIR, file);
      if (name in AUDIT_EXPECTATIONS) continue;
      expect(readFileSync(file, "utf8"), name).not.toMatch(/\baudit:/);
    }
  });
});
