// =====================================================================
// strict 미이행 검사: tsconfig 는 strict 를 켰지만(2026-12-08) verbatimModuleSyntax, erasableSyntaxOnly 는 아직 끔. 그래서
// tsc 에 --strict --verbatimModuleSyntax --erasableSyntaxOnly 를 명령행으로 더해 돌리고,
// 파일별 오류 수를 scripts/strict.baseline.json 에 고정한다. 그보다 늘면 실패한다.
// 세 옵션은 Node 의 TypeScript 실행(nodejs.org/api/typescript.html)과 맞춘 것이다.
// 남은 두 옵션을 tsconfig.json 에서 켜면 이 검사를 지운다. 절대 baseline 을 올리지 않는다.
//
// 프로젝트: tsconfig.json, api/tsconfig.json(있으면 따로 센다. NodeNext 해석이라 오류가 다르다).
// baseline 모양: { "<프로젝트>": { "<파일>": 오류 수 } }
//
// 사용:
//   node scripts/check-strict.mjs            검사
//   node scripts/check-strict.mjs --update   baseline 재생성
//   --root <dir>                             다른 저장소 루트(테스트용)
// =====================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASELINE_PATH = "scripts/strict.baseline.json";
const PROJECTS = ["tsconfig.json", "api/tsconfig.json"];
const STRICT_FLAGS = [
  "--strict",
  "--verbatimModuleSyntax",
  "--erasableSyntaxOnly",
];

/** @typedef {{ file: string, line: number, code: string, text: string }} TscError */
/** @typedef {Record<string, Record<string, number>>} Counts */

const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");

// 프로젝트 하나를 돌려 {오류 목록} 을 돌려준다. 오류 한 줄: 파일(줄,열): error TSxxxx: 메시지
/**
 * @param {string} root
 * @param {string} project
 */
function runProject(root, project) {
  const r = spawnSync(
    process.execPath,
    [tsc, "--noEmit", "--pretty", "false", "-p", project, ...STRICT_FLAGS],
    { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  /** @type {TscError[]} */
  const errors = [];
  for (const line of `${r.stdout}${r.stderr}`.split("\n")) {
    const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(line);
    if (m) {
      // 정규식이 맞으면 캡처 그룹 네 개가 모두 있다.
      const [, file, row, code, text] =
        /** @type {[string, string, string, string, string]} */ (
          /** @type {unknown} */ (m)
        );
      errors.push({ file, line: Number(row), code, text });
    } else if (/^error (TS\d+): /.test(line)) {
      errors.push({
        file: "(전역)",
        line: 0,
        code: line.slice(6, 12),
        text: line,
      });
    }
  }
  return errors;
}

/** @param {string} root */
export function scan(root) {
  /** @type {Record<string, TscError[]>} */
  const result = {};
  for (const project of PROJECTS) {
    if (!existsSync(join(root, project))) continue;
    result[project] = runProject(root, project);
  }
  return result;
}

// {프로젝트: 오류 목록} 을 {프로젝트: {파일: 수}} 로 줄인다(0인 항목 제외, 정렬).
/** @param {Record<string, TscError[]>} result */
function toCounts(result) {
  /** @type {Counts} */
  const counts = {};
  for (const project of Object.keys(result).sort()) {
    /** @type {Record<string, number>} */
    const byFile = {};
    for (const e of /** @type {TscError[]} */ (result[project]))
      byFile[e.file] = (byFile[e.file] ?? 0) + 1;
    const sorted = Object.fromEntries(
      Object.entries(byFile).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    if (Object.keys(sorted).length > 0) counts[project] = sorted;
  }
  return counts;
}

/**
 * @param {string} root
 * @returns {Counts}
 */
function readBaseline(root) {
  try {
    return JSON.parse(readFileSync(join(root, BASELINE_PATH), "utf8"));
  } catch {
    return {};
  }
}

function main() {
  const argv = process.argv.slice(2);
  const rootIdx = argv.indexOf("--root");
  const root =
    rootIdx >= 0
      ? resolve(argv[rootIdx + 1] ?? ".")
      : join(dirname(fileURLToPath(import.meta.url)), "..");
  const result = scan(root);
  const counts = toCounts(result);
  if (argv.includes("--update")) {
    mkdirSync(dirname(join(root, BASELINE_PATH)), { recursive: true });
    writeFileSync(
      join(root, BASELINE_PATH),
      `${JSON.stringify(counts, null, 2)}\n`,
    );
    const files = Object.values(counts).reduce(
      (n, byFile) => n + Object.keys(byFile).length,
      0,
    );
    console.log(`baseline 갱신: 파일 ${files}개`);
    process.exit(0);
  }
  const baseline = readBaseline(root);
  let failed = false;
  let shrunk = false;
  for (const project of Object.keys({ ...baseline, ...counts }).sort()) {
    const now = counts[project] ?? {};
    const was = baseline[project] ?? {};
    for (const file of Object.keys({ ...was, ...now }).sort()) {
      const n = now[file] ?? 0;
      const allowed = was[file] ?? 0;
      if (n < allowed) shrunk = true;
      if (n <= allowed) continue;
      failed = true;
      console.error(`${project} ${file}: ${n} (baseline ${allowed})`);
      for (const e of result[project] ?? []) {
        if (e.file === file) {
          console.error(`  ${file}:${e.line}: ${e.code} ${e.text}`);
        }
      }
    }
  }
  /** @type {Record<string, number>} */
  const byCode = {};
  let total = 0;
  for (const errors of Object.values(result)) {
    for (const e of errors) {
      byCode[e.code] = (byCode[e.code] ?? 0) + 1;
      total += 1;
    }
  }
  for (const [project, errors] of Object.entries(result)) {
    console.log(`${project}: ${errors.length}`);
  }
  for (const code of Object.keys(byCode).sort()) {
    console.log(`${code}: ${byCode[code]}`);
  }
  console.log(`합계: ${total}`);
  if (shrunk && !failed) {
    console.log(
      "baseline보다 오류가 줄었다. node scripts/check-strict.mjs --update 로 baseline을 갱신한다.",
    );
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
