// 사이트 이름 비교 가드. 사이트 차이의 정본은 packages/core/sites/sites.ts 이고 코드는 그 값(스위치, 글자)을 읽는다.
// 웹(apps/web/src), 서버(apps/api, 루트 api/), core 의 테스트가 아닌 코드에서 사이트를 이름으로 가르면 실패한다.
// sites.ts 는 데이터만 두고 비교가 없어 허용 목록에도 없다.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../..");
const DIRS = ["apps/web/src", "apps/api", "api", "packages/core"];
const SOURCE = /\.(ts|tsx|js|jsx|mjs)$/;
const TEST_FILE = /\.(test|testkit)\.|[tT]est(Kit|Utils|Helpers|Router)\.tsx?$/;
const SITE_NAMES = new Set(["winning", "schoolmentor"]);
const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

// 사이트를 고르는 파일. 여기서는 이름을 봐야 한다.
const SITE_PICKERS = ["apps/web/src/config/site.ts", "apps/api/_lib/site.ts"];

// 이용권 판정. 판정 함수 하나로 옮기는 작업이 따로 있다.
const USAGE_JUDGEMENT = [
  "apps/api/_lib/growth/intake/entitlement.ts",
  "apps/api/_lib/growth/report/advance.ts",
  "apps/api/_lib/growth/report/reportDb.ts",
  "apps/api/_lib/inquiry/compose.ts",
  "apps/api/_lib/inquiry/generateDb.ts",
  "apps/api/_lib/performance/tenantCredit.ts",
  "apps/api/_lib/selfeval/access.ts",
  "apps/api/_lib/selfeval/db.ts",
  "apps/api/_lib/selfeval/steps/credit.ts",
  "apps/api/_lib/serviceAccess.ts",
  "apps/api/_routes/account/check-service-access.ts",
  "apps/api/_routes/diagnosis/access.ts",
  "apps/api/_routes/diagnosis/consume.ts",
  "apps/api/_routes/diagnosis/submit.ts",
  "apps/api/_routes/performance/recommend-topics.ts",
];

// 아직 옮기지 않은 파일. 옮길 때마다 지운다.
const PENDING = [
  "apps/web/src/components/mypage/ProfileTab.tsx",
  "apps/web/src/lib/kakao/copy.ts",
  "apps/web/src/lib/parentLink.ts",
  "apps/web/src/pages/FindAccount.tsx",
  "apps/web/src/pages/Login.tsx",
  "apps/web/src/pages/MyPage.tsx",
  "apps/web/src/pages/OnlineInquiry.tsx",
  "apps/web/src/pages/admin/members/MembersAdmin.tsx",
  "apps/web/src/pages/admin/service-credit/ServiceCreditAdjustEntry.tsx",
  "apps/api/_lib/console/maskName.ts",
  "apps/api/_lib/consult/notify.ts",
  "apps/api/_lib/messaging/alimtalkTemplates.ts",
  "apps/api/_lib/service-credit/programs.ts",
  "apps/api/_lib/signup/gate.ts",
  "apps/api/_routes/account/change-phone.ts",
  "apps/api/_routes/account/lookup-child.ts",
  "apps/api/_routes/account/send-phone-code.ts",
  "apps/api/_routes/account/signup-welcome.ts",
  "apps/api/_routes/admin/members-detail.ts",
  "apps/api/_routes/admin/tenants-purge.ts",
  "apps/api/_routes/admin/tenants-students.ts",
  "apps/api/_routes/apply/create-consult-request.ts",
  "apps/api/_routes/enrollment/join-tenant-lookup.ts",
  "apps/api/_routes/enrollment/join-tenant.ts",
  "apps/api/_routes/enrollment/self-assign.ts",
  "apps/api/_routes/goal/daily-record.ts",
];

const ALLOWED = [...SITE_PICKERS, ...USAGE_JUDGEMENT, ...PENDING];

function isSiteName(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) && SITE_NAMES.has(node.text);
}

function isNameComparison(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node)) {
    return (
      EQUALITY.has(node.operatorToken.kind) &&
      (isSiteName(node.left) || isSiteName(node.right))
    );
  }
  if (ts.isCaseClause(node)) return isSiteName(node.expression);
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return callee.text === "isSchoolmentorSite";
  // ["schoolmentor"].includes(site.key) 꼴.
  return (
    ts.isPropertyAccessExpression(callee) &&
    ["includes", "indexOf"].includes(callee.name.text) &&
    ts.isArrayLiteralExpression(callee.expression) &&
    callee.expression.elements.some(isSiteName)
  );
}

/** 이름 비교가 있는 줄 번호. */
function comparisonLines(fileName: string, text: string): number[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (isNameComparison(node)) {
      const start = source.getLineAndCharacterOfPosition(node.getStart());
      lines.push(start.line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = join(ROOT, dir, entry.name);
      if (entry.name === "node_modules") return [];
      if (entry.isDirectory()) return sourceFiles(relative(ROOT, path));
      return SOURCE.test(entry.name) && !TEST_FILE.test(entry.name)
        ? [relative(ROOT, path)]
        : [];
    },
  );
}

const found = new Map(
  DIRS.flatMap(sourceFiles).flatMap((path): [string, number[]][] => {
    const lines = comparisonLines(path, readFileSync(join(ROOT, path), "utf8"));
    return lines.length ? [[path, lines]] : [];
  }),
);

describe("사이트 이름 비교 가드", () => {
  test.each([
    'site.key === "schoolmentor";',
    '"winning" !== getSiteKey();',
    'switch (key) { case "winning": break; }',
    "isSchoolmentorSite() && run();",
    '["schoolmentor"].includes(site.key);',
  ])("이름 비교로 본다: %s", (code) => {
    expect(comparisonLines("sample.ts", code)).toEqual([1]);
  });

  test.each([
    'type SiteKey = "winning" | "schoolmentor";',
    'const reply = { reason: "schoolmentor" };',
    "site.features.coupons === true;",
  ])("이름 비교가 아니다: %s", (code) => {
    expect(comparisonLines("sample.ts", code)).toEqual([]);
  });

  test("허용한 파일 말고는 사이트 이름을 비교하지 않는다", () => {
    const offenders = [...found]
      .filter(([path]) => !ALLOWED.includes(path))
      .flatMap(([path, lines]) => lines.map((line) => `${path}:${line}`));
    expect(offenders).toEqual([]);
  });

  test("허용한 파일에는 비교가 남아 있다(없어졌으면 목록에서 지운다)", () => {
    expect(ALLOWED.filter((path) => !found.has(path))).toEqual([]);
  });
});
