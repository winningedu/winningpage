// =====================================================================
// HTTP 표준 미이행 검사: PR #491 이후 표준(CLAUDE.md api/, Code)으로 옮기지 않은 호출을 센다.
//
// 검사 대상: git 추적 파일 중 apps/web/src/, apps/api/, api/, packages/core/ 아래의 .ts .tsx .js .mjs
// (.d.ts, 테스트, vitest.config.ts, e2e 제외). TypeScript 컴파일러 API로 구문을 읽는다(타입 검사 없음).
// 파일별, 분류별 적중 수를 scripts/http-legacy.baseline.json 에 고정하고, 그보다 늘면 실패한다.
// 영역 이관 PR이 baseline을 0까지 줄인다. 절대 올리지 않는다.
//
// 사용:
//   node scripts/check-http-legacy.mjs            검사
//   node scripts/check-http-legacy.mjs --update   baseline 재생성
//   --root <dir>                                  다른 저장소 루트(테스트용)
// =====================================================================

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

/**
 * @typedef {{ hono: boolean }} RuleContext
 * @typedef {{
 *   scope: string,
 *   match: (call: ts.CallExpression, sf: ts.SourceFile, ctx: RuleContext) => boolean,
 *   exempt?: RegExp,
 * }} Rule
 * @typedef {Record<string, { line: number, text: string }[]>} FileHits
 * @typedef {Record<string, Record<string, number>>} Counts
 */

const BASELINE_PATH = "scripts/http-legacy.baseline.json";

const CATEGORIES = [
  "browserDb",
  "legacyFetch",
  "legacyError",
  "outsideHandler",
  "okSuccess",
  "legacyHandler",
];

const EXEMPT = [
  /\.d\.ts$/,
  /\.(test|spec|testkit)\./,
  /(^|\/)__tests__\//,
  /\/fixtures\//,
  /^e2e\//,
  /(^|\/)vitest\.config\.ts$/,
];

const NOT_DB_RECEIVER =
  /^(Array|Buffer|Object|String|Set|Map|Promise|(U|Ui|I)nt(8|16|32)(Clamped)?Array|Float(32|64)Array|BigU?Int64Array)$/;
const WRITE_METHODS = ["insert", "update", "upsert", "delete"];

/**
 * @param {ts.Node} node
 * @param {(node: ts.Node) => void} fn
 */
function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => visit(c, fn));
}

// X.from(...) 뒤에 이어 붙은 메서드 이름들
/** @param {ts.CallExpression} call */
function chainMethods(call) {
  const out = [];
  /** @type {ts.Node} */
  let cur = call;
  while (
    ts.isPropertyAccessExpression(cur.parent) &&
    cur.parent.expression === cur &&
    ts.isCallExpression(cur.parent.parent) &&
    cur.parent.parent.expression === cur.parent
  ) {
    out.push(cur.parent.name.text);
    cur = cur.parent.parent;
  }
  return out;
}

/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 */
function isBrowserDb(call, sf) {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const recv = callee.expression.getText(sf);
  if (callee.name.text === "rpc") return call.arguments.length > 0;
  if (callee.name.text !== "from" || call.arguments.length === 0) return false;
  if (/\.storage$/.test(recv)) return true;
  if (NOT_DB_RECEIVER.test(recv)) return false;
  const methods = chainMethods(call);
  return (
    methods.some((m) => m === "select" || WRITE_METHODS.includes(m)) ||
    ts.isStringLiteralLike(/** @type {ts.Expression} */ (call.arguments[0]))
  );
}

// 호출을 감싼 함수의 매개변수 이름인지 본다.
/**
 * @param {string} name
 * @param {ts.CallExpression} call
 */
function isParameter(name, call) {
  for (
    let n = /** @type {ts.Node | undefined} */ (call.parent);
    n !== undefined;
    n = n.parent
  ) {
    if (
      ts.isFunctionLike(n) &&
      n.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === name)
    ) {
      return true;
    }
  }
  return false;
}

// 식별자 인수는 같은 파일 안 선언(호출보다 앞선 것 중 마지막)의 초기값 글자로 푼다.
// 매개변수이거나 문자열, 템플릿 리터럴로 풀리지 않으면 null(어디로 가는지 모름).
/**
 * @param {ts.Expression} arg
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 */
function argText(arg, call, sf) {
  if (!ts.isIdentifier(arg)) return arg.getText(sf);
  if (isParameter(arg.text, call)) return null;
  /** @type {string | null} */
  let resolved = null;
  visit(sf, (d) => {
    if (
      ts.isVariableDeclaration(d) &&
      ts.isIdentifier(d.name) &&
      d.name.text === arg.text &&
      d.initializer &&
      d.getStart(sf) < call.getStart(sf)
    ) {
      resolved =
        ts.isStringLiteralLike(d.initializer) ||
        ts.isTemplateExpression(d.initializer)
          ? d.initializer.getText(sf)
          : null;
    }
  });
  return resolved;
}

/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 */
function isLegacyFetch(call, sf) {
  const callee = call.expression.getText(sf);
  if (callee === "apiFetch") return true;
  if (!/^(fetch|window\.fetch|globalThis\.fetch)$/.test(callee)) return false;
  const first = call.arguments[0];
  if (first === undefined) return false;
  const text = argText(first, call, sf);
  return text === null || text.includes("/api");
}

const RESPONSE_RECEIVER = /^(res|response|resp)$|Res$/;

// res.status(N).json(...) 형태의 응답 쓰기 호출을 읽는다. 응답 호출이 아니면 null.
/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 */
function responseCall(call, sf) {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const method = callee.name.text;
  if (!["json", "send", "end"].includes(method)) return null;
  // 인수 없는 json()은 fetch Response 본문 읽기다
  if (method === "json" && call.arguments.length === 0) return null;
  let obj = callee.expression;
  /** @type {string | null} */
  let status = null;
  while (
    ts.isCallExpression(obj) &&
    ts.isPropertyAccessExpression(obj.expression)
  ) {
    if (obj.expression.name.text === "status") {
      status = obj.arguments[0]?.getText(sf) ?? null;
    }
    obj = obj.expression.expression;
  }
  const name = ts.isIdentifier(obj)
    ? obj.text
    : ts.isPropertyAccessExpression(obj)
      ? obj.name.text
      : null;
  if (name === null || !RESPONSE_RECEIVER.test(name)) return null;
  return { method, status, arg: call.arguments[0] };
}

// Hono 컨텍스트 응답 c.json(body, status), c.text(text, status) 를 읽는다. 응답 호출이 아니면 null.
const HONO_CONTEXT = /^(c|ctx|context)$/;

/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 */
function honoResponseCall(call, sf) {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee)) return null;
  const method = callee.name.text;
  if (method !== "json" && method !== "text") return null;
  if (!ts.isIdentifier(callee.expression)) return null;
  if (!HONO_CONTEXT.test(callee.expression.text)) return null;
  if (call.arguments.length === 0) return null;
  return {
    method,
    status: call.arguments[1]?.getText(sf) ?? null,
    arg: call.arguments[0],
  };
}

// 객체 리터럴 인수에 이름이 names 중 하나인 멤버가 있는지 본다.
/**
 * @param {ts.Expression | undefined} arg
 * @param {ts.SourceFile} sf
 * @param {string[]} names
 */
function hasMember(arg, sf, names) {
  if (arg === undefined || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      names.includes(p.name.getText(sf)),
  );
}

// 상태 코드 글자가 400 이상 숫자이거나 숫자가 아니면 오류로 본다(상태 없음은 성공).
/** @param {string | null} status */
function isErrorStatus(status) {
  if (status === null) return false;
  return /^\d+$/.test(status) ? Number(status) >= 400 : true;
}

/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 * @param {RuleContext} ctx
 */
function isLegacyError(call, sf, ctx) {
  if (ctx.hono) {
    // Hono 파일의 오류는 problemResponse 나 ProblemError 로 낸다. c.json 의 error, detail 바디와 c.text 오류는 옛 모양이다.
    const h = honoResponseCall(call, sf);
    if (h !== null && isErrorStatus(h.status)) {
      if (h.method === "text") return true;
      if (hasMember(h.arg, sf, ["error", "detail"])) return true;
    }
  }
  const callee = call.expression.getText(sf);
  if (callee === "sendError") {
    const shape = call.arguments[1];
    return !(
      shape !== undefined &&
      ts.isStringLiteralLike(shape) &&
      shape.text === "problem"
    );
  }
  if (callee === "defineHandler") {
    const opts = call.arguments[0];
    if (opts === undefined || !ts.isObjectLiteralExpression(opts)) return false;
    const prop = opts.properties.find(
      (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === "errorShape",
    );
    return !(
      prop !== undefined &&
      ts.isPropertyAssignment(prop) &&
      ts.isStringLiteralLike(prop.initializer) &&
      prop.initializer.text === "problem"
    );
  }
  const r = responseCall(call, sf);
  return r !== null && isErrorStatus(r.status);
}

// 성공 본문(.json, 오류 상태 아님)에 ok 멤버가 있는지 본다.
/**
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sf
 * @param {RuleContext} ctx
 */
function isOkSuccess(call, sf, ctx) {
  if (ctx.hono) {
    const h = honoResponseCall(call, sf);
    if (h !== null && h.method === "json" && !isErrorStatus(h.status)) {
      return hasMember(h.arg, sf, ["ok"]);
    }
  }
  const r = responseCall(call, sf);
  if (r === null || r.method !== "json" || isErrorStatus(r.status)) {
    return false;
  }
  if (r.arg === undefined || !ts.isObjectLiteralExpression(r.arg)) return false;
  return r.arg.properties.some(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      p.name.getText(sf) === "ok",
  );
}

/** @type {Record<string, Rule>} */
const RULES = {
  browserDb: { scope: "src", match: isBrowserDb },
  legacyFetch: {
    scope: "src",
    match: isLegacyFetch,
    exempt: /^apps\/web\/src\/lib\/(apiFetch\.ts|http\/client\.ts)$/,
  },
  legacyError: {
    scope: "api",
    match: isLegacyError,
    exempt: /^apps\/api\/_lib\/httpResponse\.ts$/,
  },
  okSuccess: { scope: "api", match: isOkSuccess },
  // 아직 Hono 로 옮기지 않은 defineHandler 호출. 0 이 되면 handler.ts 를 지운다.
  legacyHandler: {
    scope: "api",
    match: (call, sf) => call.expression.getText(sf) === "defineHandler",
  },
};

// Hono 앱이나 미들웨어를 쓰는 파일: apps/api/_lib/hono/ 안, 또는 apps/api/_routes/ 에서 hono 나 _lib/hono/ 를 import 하는 파일.
/**
 * @param {string} file
 * @param {string} text
 */
function isHonoFile(file, text) {
  if (file.startsWith("apps/api/_lib/hono/")) return true;
  if (!file.startsWith("apps/api/_routes/")) return false;
  return /from\s+["'](hono(\/[^"']*)?|[^"']*_lib\/hono\/[^"']*)["']/.test(text);
}

// Hono 진입 함수: export default { fetch: app.fetch } (객체 리터럴의 fetch 속성).
/** @param {ts.Node} node */
function isFetchObjectDefaultExport(node) {
  return (
    ts.isExportAssignment(node) &&
    !node.isExportEquals &&
    ts.isObjectLiteralExpression(node.expression) &&
    node.expression.properties.some(
      (p) =>
        (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
        p.name.getText() === "fetch",
    )
  );
}

/**
 * @param {string} file
 * @param {string} text
 */
function analyze(file, text) {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const side = file.startsWith("apps/web/src/") ? "src" : "api";
  const ctx = { hono: isHonoFile(file, text) };
  /** @type {FileHits} */
  const found = {};
  let callsDefineHandler = false;
  visit(sf, (node) => {
    if (isFetchObjectDefaultExport(node)) callsDefineHandler = true;
    if (!ts.isCallExpression(node)) return;
    if (node.expression.getText(sf) === "defineHandler") {
      callsDefineHandler = true;
    }
    for (const [category, rule] of Object.entries(RULES)) {
      if (rule.scope !== side || rule.exempt?.test(file)) continue;
      if (!rule.match(node, sf, ctx)) continue;
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      const list = found[category] ?? [];
      const first = node.getText(sf).split("\n")[0] ?? "";
      list.push({ line, text: first.trim() });
      found[category] = list;
    }
  });
  return { found, callsDefineHandler };
}

const MANIFESTS = ["apps/api/_routes/manifest.ts"];
// 단독 엔드포인트 본문. 루트 api/ 는 본문을 다시 내보내기만 하는 진입 파일이라 대상이 아니다.
const STANDALONE_ENDPOINT =
  /^apps\/api\/([^_/][^/]*|cron\/[^/]+|performance\/[^/]+)\.ts$/;

// 매니페스트의 import("./x.js") 지정자를 apps/api/_routes/x.ts 경로로 바꾼다.
/**
 * @param {string} root
 * @param {string} manifest
 */
function manifestTargets(root, manifest) {
  let text;
  try {
    text = readFileSync(join(root, manifest), "utf8");
  } catch {
    return [];
  }
  const sf = ts.createSourceFile(manifest, text, ts.ScriptTarget.Latest, true);
  /** @type {string[]} */
  const targets = [];
  visit(sf, (node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      const spec = node.arguments[0].text.replace(/\.js$/, ".ts");
      targets.push(
        /^(#api|@winning\/api)\//.test(spec)
          ? spec.replace(/^(#api|@winning\/api)\//, "apps/api/")
          : posix.join(posix.dirname(manifest), spec),
      );
    }
  });
  return targets;
}

/**
 * git 이 추적하는 파일 중 검사 대상.
 * @param {string} root
 */
export function targetFiles(root) {
  return execFileSync("git", ["ls-files"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => /^(apps\/web\/src|apps\/api|api|packages\/core)\//.test(f))
    .filter((f) => /\.(ts|tsx|js|mjs)$/.test(f))
    .filter((f) => !EXEMPT.some((re) => re.test(f)));
}

/** @param {string} root */
export function scan(root) {
  const files = targetFiles(root);
  const endpoints = new Set([
    ...MANIFESTS.flatMap((m) => manifestTargets(root, m)),
    ...files.filter(
      (f) =>
        STANDALONE_ENDPOINT.test(f) &&
        !/^apps\/api\/(router|app)(-\d+)?\.ts$/.test(f),
    ),
  ]);
  /** @type {Record<string, FileHits>} */
  const hits = {};
  for (const file of files) {
    const { found, callsDefineHandler } = analyze(
      file,
      readFileSync(join(root, file), "utf8"),
    );
    if (endpoints.has(file) && !callsDefineHandler) {
      found.outsideHandler = [{ line: 1, text: "defineHandler 호출 없음" }];
    }
    if (Object.keys(found).length > 0) hits[file] = found;
  }
  return hits;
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

// 파일별 적중 목록을 {파일: {분류: 수}} 로 줄인다(0인 항목 제외, 파일명 정렬).
/** @param {Record<string, FileHits>} hits */
function toCounts(hits) {
  /** @type {Counts} */
  const counts = {};
  for (const file of Object.keys(hits).sort()) {
    for (const category of CATEGORIES) {
      const n = /** @type {FileHits} */ (hits[file])[category]?.length ?? 0;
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
      "baseline보다 적중이 줄었다. node scripts/check-http-legacy.mjs --update 로 baseline을 갱신한다.",
    );
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
