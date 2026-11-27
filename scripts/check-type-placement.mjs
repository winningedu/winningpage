// =====================================================================
// 타입 배치 검사: 소유자 규칙(2026-11-27)을 어긴 선언을 센다.
//
// 분류:
//   handContractType          api/_routes/** 와 src/**/api.ts 에서 손으로 쓴 interface, 객체 리터럴 type.
//                             요청과 응답 타입은 shared/<도메인> 의 zod 계약(z.output, z.input)에서만 온다.
//   lateTypeDecl              첫 런타임 문 뒤에 선언한 최상위 interface, type.
//                             한 파일만 쓰는 타입은 import 바로 아래 맨 위에 둔다.
//
// 검사 대상: git 추적 파일 중 src/, api/, shared/ 아래의 .ts .tsx (.d.ts, 테스트 제외).
// TypeScript 컴파일러 API로 구문만 읽는다(타입 검사 없음).
// 파일별, 분류별 적중 수를 scripts/type-placement.baseline.json 에 고정하고, 그보다 늘면 실패한다.
// 절대 올리지 않는다.
//
// 사용:
//   node scripts/check-type-placement.mjs            검사
//   node scripts/check-type-placement.mjs --update   baseline 재생성
//   --root <dir>                                     다른 저장소 루트(테스트용)
// =====================================================================

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const BASELINE_PATH = "scripts/type-placement.baseline.json";

const CATEGORIES = ["handContractType", "lateTypeDecl"];

const EXEMPT = [
  /\.d\.ts$/,
  /\.(test|spec|testkit)\./,
  /(^|\/)__tests__\//,
  /\/fixtures\//,
];

function parse(file, text) {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function lineOf(node, sf) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

const isHandContractFile = (file) =>
  file.startsWith("api/_routes/") || /^src\/.*(^|\/)api\.ts$/.test(file);

function handContractType(sf, file) {
  if (!isHandContractFile(file)) return [];
  const hits = [];
  for (const node of sf.statements) {
    const isHand =
      ts.isInterfaceDeclaration(node) ||
      (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type));
    if (isHand) {
      hits.push({ line: lineOf(node, sf), text: `${node.name.text}` });
    }
  }
  return hits;
}

const isTypeDecl = (node) =>
  ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);

// import, export 선언(재수출 포함), 타입 선언, 빈 문장은 런타임 문이 아니다.
const isRuntimeStatement = (node) =>
  !(
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isEmptyStatement(node) ||
    isTypeDecl(node)
  );

function lateTypeDecl(sf) {
  const hits = [];
  let seenRuntime = false;
  for (const node of sf.statements) {
    if (isRuntimeStatement(node)) seenRuntime = true;
    else if (seenRuntime && isTypeDecl(node)) {
      hits.push({ line: lineOf(node, sf), text: node.name.text });
    }
  }
  return hits;
}

export function scan(root) {
  const files = execFileSync("git", ["ls-files"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => /^(src|api|shared)\//.test(f))
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .filter((f) => !EXEMPT.some((re) => re.test(f)));
  const hits = {};
  for (const file of files) {
    const sf = parse(file, readFileSync(join(root, file), "utf8"));
    const found = {};
    const hand = handContractType(sf, file);
    if (hand.length > 0) found.handContractType = hand;
    const late = lateTypeDecl(sf);
    if (late.length > 0) found.lateTypeDecl = late;
    if (Object.keys(found).length > 0) hits[file] = found;
  }
  return hits;
}

function readBaseline(root) {
  try {
    return JSON.parse(readFileSync(join(root, BASELINE_PATH), "utf8"));
  } catch {
    return {};
  }
}

// 파일별 적중 목록을 {파일: {분류: 수}} 로 줄인다(0인 항목 제외, 파일명 정렬).
function toCounts(hits) {
  const counts = {};
  for (const file of Object.keys(hits).sort()) {
    for (const category of CATEGORIES) {
      const n = hits[file][category]?.length ?? 0;
      if (n === 0) continue;
      counts[file] ??= {};
      counts[file][category] = n;
    }
  }
  return counts;
}

function main() {
  const argv = process.argv.slice(2);
  const rootIdx = argv.indexOf("--root");
  const root =
    rootIdx >= 0
      ? resolve(argv[rootIdx + 1] ?? ".")
      : join(dirname(fileURLToPath(import.meta.url)), "..");
  const hits = scan(root);
  if (argv.includes("--update")) {
    const counts = toCounts(hits);
    mkdirSync(dirname(join(root, BASELINE_PATH)), { recursive: true });
    writeFileSync(
      join(root, BASELINE_PATH),
      `${JSON.stringify(counts, null, 2)}\n`,
    );
    console.log(`baseline 갱신: 파일 ${Object.keys(counts).length}개`);
    process.exit(0);
  }
  const baseline = readBaseline(root);
  let failed = false;
  let shrunk = false;
  const files = new Set([...Object.keys(hits), ...Object.keys(baseline)]);
  for (const file of [...files].sort()) {
    for (const category of CATEGORIES) {
      const list = hits[file]?.[category] ?? [];
      const allowed = baseline[file]?.[category] ?? 0;
      if (list.length < allowed) shrunk = true;
      if (list.length <= allowed) continue;
      failed = true;
      console.error(
        `${file}: ${category} ${list.length} (baseline ${allowed})`,
      );
      for (const h of list) console.error(`  ${file}:${h.line}: ${h.text}`);
    }
  }
  const counts = toCounts(hits);
  for (const category of CATEGORIES) {
    const total = Object.values(counts).reduce(
      (sum, byCategory) => sum + (byCategory[category] ?? 0),
      0,
    );
    console.log(`${category}: ${total}`);
  }
  if (shrunk && !failed) {
    console.log(
      "baseline보다 적중이 줄었다. node scripts/check-type-placement.mjs --update 로 baseline을 갱신한다.",
    );
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
