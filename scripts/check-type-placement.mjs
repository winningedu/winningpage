// =====================================================================
// 타입 배치 검사: 소유자 규칙(2026-11-27)을 어긴 선언을 센다.
//
// 분류:
//   handContractType          손으로 쓴 interface, 객체 리터럴 type 중 계약 타입 자리의 것.
//                             요청과 응답 타입은 shared/<도메인> 의 zod 계약(z.output, z.input)에서만 온다.
//                             shared/ 는 이름과 상관없이 전부, api/ 는 이름이 Request, Response, Body, Payload,
//                             Query, Params, Dto, Result, View, Row 로 끝나는 것, src/ 는 api.ts, queries.ts,
//                             *Api.ts, 이름에 Payload 가 든 파일은 전부, 그 밖 파일(types.ts 류 포함)은 이름이 Request,
//                             Response, Body, Payload, Query, Params, Dto 로 끝나는 것.
//   lateTypeDecl              첫 런타임 문 뒤에 선언한 최상위 interface, type.
//                             한 파일만 쓰는 타입은 import 바로 아래 맨 위에 둔다.
//   sharedTypeOutsideTypesFile
//                             types.ts, shared/ 밖 파일에서 export 한 타입을 다른 두 파일 이상이 import 하는 경우(선언마다 1).
//                             둘 이상이 쓰는 타입은 <도메인>/types.ts, 여러 도메인이 쓰면 shared/ 에 둔다.
//                             import 그래프는 git 추적 파일의 상대 경로와 @/(apps/web/src/*), #shared/, #core/, #api/,
//                             @winning/(shared|core|api)/ 별칭만 구문으로 푼다.
//   untypedApiParse          apps/web/src/ 의 브라우저 API 호출이 스키마 없이 파싱되는 곳. api, ky 체인의 .json() 과 .json<T>(),
//                             응답(await api..., .json(...) 결과)에 바로 건 as, <T> 단언. as unknown, as const 는 제외.
//   localTypeDecl            함수, 메서드, 블록 안에서 선언한 interface, type(최상위가 아닌 것).
//   objectTypeAlias          type X = { ... } 객체 리터럴 별칭. 객체 타입은 interface 로 쓴다(소유자 결정).
//                             유니온, 매핑, 조건부, z.infer, z.output 별칭은 대상이 아니다.
//   longInlineObjectType     매개변수, 반환 타입, 변수 표기, 제네릭 인수 자리의 멤버 4개 이상 인라인 객체 타입.
//                             최상위 type, interface 선언 안은 제외한다.
//   runtimeInTypesFile       이름이 types.ts 인 파일의 런타임 문(문장마다 1). 상수는 다른 파일에 둔다.
//   crossDomainTypesImport   다른 도메인의 types.ts 에서 가져오는 import 선언(선언마다 1).
//                             도메인 = core, apps/web/src/lib, apps/web/src/pages, apps/web/src/components, apps/api/_lib, apps/api/_routes 바로 밑 첫 폴더 이름.
//                             루트에 바로 놓인 파일은 도메인이 없어 대상이 아니다. 같은 도메인과 shared/ 는 허용한다.
//   singleUseExportedType    shared/, zod 계약 파일 밖에서 export 한 타입을 다른 파일 정확히 하나만 가져오는 경우(선언마다 1).
//                             선언한 파일이 자기 선언 밖에서 그 타입을 쓰면 세지 않는다.
//                             그 타입은 쓰는 파일 맨 위로 옮긴다. packages/core/db/database.types.ts 는 생성 파일이라 제외한다.
//
// 검사 대상: git 추적 파일 중 apps/web/src/, apps/api/, api/, packages/shared/, packages/core/ 아래의
// .ts .tsx (.d.ts, 테스트 제외).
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
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

/** @typedef {{ line: number, text: string }} Hit */
/** @typedef {Map<string, ts.SourceFile>} ParsedFiles */
/** @typedef {Map<string, Map<string, Set<string>>>} Importers */
/** @typedef {Record<string, Record<string, Hit[]>>} Hits */
/** @typedef {Record<string, Record<string, number>>} Counts */

const BASELINE_PATH = "scripts/type-placement.baseline.json";

const CATEGORIES = [
  "handContractType",
  "lateTypeDecl",
  "sharedTypeOutsideTypesFile",
  "untypedApiParse",
  "localTypeDecl",
  "objectTypeAlias",
  "longInlineObjectType",
  "runtimeInTypesFile",
  "crossDomainTypesImport",
  "singleUseExportedType",
];

const EXEMPT = [
  /\.d\.ts$/,
  /\.(test|spec|testkit)\./,
  /(^|\/)__tests__\//,
  /\/fixtures\//,
];

/**
 * @param {string} file
 * @param {string} text
 */
function parse(file, text) {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

/**
 * @param {ts.Node} node
 * @param {(node: ts.Node) => void} fn
 */
function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => visit(c, fn));
}

/**
 * @param {ts.Node} node
 * @param {ts.SourceFile} sf
 */
function lineOf(node, sf) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

// 이름 끝이 계약 타입을 뜻하는 접미사.
const API_SUFFIX =
  /(Request|Response|Body|Payload|Query|Params|Dto|Result|View|Row)$/;
const SRC_SUFFIX = /(Request|Response|Body|Payload|Query|Params|Dto)$/;
// src 에서 이름과 상관없이 손 타입을 막는 파일 이름.
const CONTRACT_FILE = /^(api|queries)\.ts$|Api\.ts$|Payload/;

// 파일에서 손으로 쓴 타입 이름이 위반인지 가르는 규칙을 고른다. 대상이 아니면 null.
/**
 * @param {string} file
 * @returns {((name: string) => boolean) | null}
 */
function contractNameRule(file) {
  if (file === "packages/core/db/database.types.ts") return null;
  if (file.startsWith("packages/shared/")) return () => true;
  if (/^(apps\/)?api\//.test(file)) return (name) => API_SUFFIX.test(name);
  // core/ 는 apps/web/src/lib 와 같은 규칙을 따른다.
  if (file.startsWith("apps/web/src/") || file.startsWith("packages/core/")) {
    return CONTRACT_FILE.test(posix.basename(file))
      ? () => true
      : (name) => SRC_SUFFIX.test(name);
  }
  return null;
}

/**
 * @param {ts.SourceFile} sf
 * @param {string} file
 * @returns {Hit[]}
 */
function handContractType(sf, file) {
  const isViolation = contractNameRule(file);
  if (isViolation === null) return [];
  /** @type {Hit[]} */
  const hits = [];
  for (const node of sf.statements) {
    const isHand =
      ts.isInterfaceDeclaration(node) ||
      (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type));
    if (isHand && isViolation(node.name.text)) {
      hits.push({ line: lineOf(node, sf), text: node.name.text });
    }
  }
  return hits;
}

/**
 * @param {ts.Node} node
 * @returns {node is ts.InterfaceDeclaration | ts.TypeAliasDeclaration}
 */
const isTypeDecl = (node) =>
  ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);

// import, export 선언(재수출 포함), 타입 선언, 빈 문장은 런타임 문이 아니다.
/**
 * @param {ts.Node} node
 */
const isRuntimeStatement = (node) =>
  !(
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isEmptyStatement(node) ||
    isTypeDecl(node)
  );

/**
 * @param {ts.SourceFile} sf
 * @returns {Hit[]}
 */
function lateTypeDecl(sf) {
  /** @type {Hit[]} */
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

const EXTENSIONS = [".ts", ".tsx"];

const ALIASES = [
  ["@/", "apps/web/src/"],
  ["#shared/", "packages/shared/"],
  ["#core/", "packages/core/"],
  ["#api/", "apps/api/"],
  ["@winning/shared/", "packages/shared/"],
  ["@winning/core/", "packages/core/"],
  ["@winning/api/", "apps/api/"],
];

// import 지정자를 추적 파일 경로로 푼다. 상대 경로와 ALIASES 의 별칭만 본다. 못 찾으면 null.
/**
 * @param {string} from
 * @param {string} spec
 * @param {Set<string>} tracked
 */
function resolveImport(from, spec, tracked) {
  let base;
  const alias = ALIASES.find(([prefix]) => spec.startsWith(prefix ?? ""));
  if (alias) base = spec.replace(alias[0] ?? "", alias[1] ?? "");
  else if (spec.startsWith(".")) base = posix.join(posix.dirname(from), spec);
  else return null;
  const stem = base.replace(/\.(js|jsx|mjs)$/, "");
  const candidates = [
    base,
    ...EXTENSIONS.map((e) => `${stem}${e}`),
    ...EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => tracked.has(c)) ?? null;
}

/**
 * @param {ts.HasModifiers} node
 */
const hasExportModifier = (node) =>
  ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ??
  false;

const ZOD_DERIVED = /\bz\.(output|input|infer)\b/;

// 파일이 export 한 타입 선언 이름과 줄. export { A } 로 따로 내보낸 것도 포함한다.
/**
 * @param {ts.SourceFile} sf
 */
function exportedTypes(sf) {
  const decls = sf.statements.filter(isTypeDecl);
  const named = new Set();
  for (const node of sf.statements) {
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier === undefined &&
      node.exportClause !== undefined &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const el of node.exportClause.elements) {
        named.add((el.propertyName ?? el.name).text);
      }
    }
  }
  return decls
    .filter((d) => hasExportModifier(d) || named.has(d.name.text))
    .map((d) => ({ name: d.name.text, line: lineOf(d, sf) }));
}

/**
 * @param {ts.SourceFile} sf
 */
const isZodContractFile = (sf) =>
  sf.statements.some(
    (n) => ts.isTypeAliasDeclaration(n) && ZOD_DERIVED.test(n.type.getText(sf)),
  );

/**
 * @param {string} file
 */
const isTypesHome = (file) =>
  posix.basename(file) === "types.ts" ||
  file.startsWith("packages/shared/") ||
  file === "packages/core/db/database.types.ts";

// 파일별로 가져온 이름을 {대상 파일: Set(이름)} 로 모은다.
/**
 * @param {string} file
 * @param {ts.SourceFile} sf
 * @param {Set<string>} tracked
 */
function importedNames(file, sf, tracked) {
  /** @type {Map<string, Set<string>>} */
  const out = new Map();
  for (const node of sf.statements) {
    if (!ts.isImportDeclaration(node)) continue;
    const bindings = node.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    if (!ts.isStringLiteral(node.moduleSpecifier)) continue;
    const target = resolveImport(file, node.moduleSpecifier.text, tracked);
    if (target === null) continue;
    const names = out.get(target) ?? new Set();
    for (const el of bindings.elements) {
      names.add((el.propertyName ?? el.name).text);
    }
    out.set(target, names);
  }
  return out;
}

// 선언 파일 -> 이름 -> 그 이름을 가져오는 다른 파일 집합
/**
 * @param {ParsedFiles} parsed
 * @returns {Importers}
 */
function buildImporters(parsed) {
  const tracked = new Set(parsed.keys());
  /** @type {Importers} */
  const importers = new Map();
  for (const [file, sf] of parsed) {
    for (const [target, names] of importedNames(file, sf, tracked)) {
      if (target === file) continue;
      const byName = importers.get(target) ?? new Map();
      for (const name of names) {
        const set = byName.get(name) ?? new Set();
        set.add(file);
        byName.set(name, set);
      }
      importers.set(target, byName);
    }
  }
  return importers;
}

// 파일이 그 타입을 자기 선언 밖에서 가리키는지 본다(다른 타입의 멤버, 함수 표기, extends 등).
// 자기 선언 안에서만 가리키는 재귀는 쓰는 것으로 치지 않는다.
/**
 * @param {ts.SourceFile} sf
 * @param {string} name
 */
function usedInOwnFile(sf, name) {
  let used = false;
  /**
   * @param {ts.Node} node
   * @param {boolean} insideOwn
   */
  const walk = (node, insideOwn) => {
    if (used) return;
    const own = insideOwn || (isTypeDecl(node) && node.name.text === name);
    if (
      !own &&
      ts.isIdentifier(node) &&
      node.text === name &&
      (ts.isTypeReferenceNode(node.parent) ||
        ts.isExpressionWithTypeArguments(node.parent) ||
        ts.isQualifiedName(node.parent))
    ) {
      used = true;
      return;
    }
    ts.forEachChild(node, (c) => walk(c, own));
  };
  walk(sf, false);
  return used;
}

// export 한 타입 중 가져오는 파일 수가 test(n, 타입 이름, 파일) 을 만족하는 것을 파일별로 모은다.
/**
 * @param {ParsedFiles} parsed
 * @param {Importers} importers
 * @param {(file: string, sf: ts.SourceFile) => boolean} skip
 * @param {(count: number, name: string, sf: ts.SourceFile) => boolean} test
 */
function exportedTypeHits(parsed, importers, skip, test) {
  /** @type {Map<string, Hit[]>} */
  const hits = new Map();
  for (const [file, sf] of parsed) {
    if (skip(file, sf)) continue;
    const byName = importers.get(file) ?? new Map();
    const found = exportedTypes(sf).filter((t) =>
      test(byName.get(t.name)?.size ?? 0, t.name, sf),
    );
    if (found.length > 0) {
      hits.set(
        file,
        found.map((t) => ({ line: t.line, text: t.name })),
      );
    }
  }
  return hits;
}

/**
 * @param {ParsedFiles} parsed
 * @param {Importers} importers
 */
const sharedTypeOutsideTypesFile = (parsed, importers) =>
  exportedTypeHits(
    parsed,
    importers,
    (file, sf) => isTypesHome(file) || isZodContractFile(sf),
    (n) => n >= 2,
  );

// shared/, zod 계약 파일, 생성 파일 밖에서 export 한 타입을 다른 파일 하나만 가져오면 그 파일 안으로 옮긴다.
// 선언한 파일도 그 타입을 쓰면 쓰는 곳이 둘이라 대상이 아니다(옮기면 원래 파일이 다시 가져와야 한다).
/**
 * @param {ParsedFiles} parsed
 * @param {Importers} importers
 */
const singleUseExportedType = (parsed, importers) =>
  exportedTypeHits(
    parsed,
    importers,
    (file, sf) =>
      file.startsWith("packages/shared/") ||
      file === "packages/core/db/database.types.ts" ||
      isZodContractFile(sf),
    (n, name, sf) => n === 1 && !usedInOwnFile(sf, name),
  );

const API_ROOTS = new Set(["api", "ky"]);

// 괄호, await, !, as 를 벗기고 호출 체인을 따라 내려가 뿌리 식별자와 호출한 메서드 이름들을 모은다.
/**
 * @param {ts.Expression} expr
 */
function chainInfo(expr) {
  /** @type {string[]} */
  const methods = [];
  let node = expr;
  for (;;) {
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node)
    ) {
      node = node.expression;
    } else if (ts.isCallExpression(node)) {
      if (ts.isPropertyAccessExpression(node.expression)) {
        methods.push(node.expression.name.text);
      }
      node = node.expression;
    } else if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      node = node.expression;
    } else break;
  }
  return { root: ts.isIdentifier(node) ? node.text : null, methods };
}

/**
 * @param {ts.Expression} node
 * @returns {ts.Expression}
 */
const unwrapParens = (node) =>
  ts.isParenthesizedExpression(node) ? unwrapParens(node.expression) : node;

// 브라우저 API 응답은 .json(schema) 로 파싱한다. 인수 없는 .json(), 타입 인수 .json<T>(), 응답에 바로 건 as 단언을 센다.
/**
 * @param {ts.SourceFile} sf
 * @param {string} file
 * @returns {Hit[]}
 */
function untypedApiParse(sf, file) {
  if (!file.startsWith("apps/web/src/")) return [];
  /** @type {Hit[]} */
  const hits = [];
  visit(sf, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "json"
    ) {
      const { root } = chainInfo(node);
      const untyped =
        node.arguments.length === 0 || (node.typeArguments?.length ?? 0) > 0;
      if (API_ROOTS.has(root ?? "") && untyped) {
        hits.push({ line: lineOf(node, sf), text: ".json 에 스키마 없음" });
      }
    }
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      if (
        node.type.kind === ts.SyntaxKind.UnknownKeyword ||
        (ts.isTypeReferenceNode(node.type) &&
          node.type.typeName.getText(sf) === "const")
      ) {
        return;
      }
      const inner = unwrapParens(node.expression);
      const { root, methods } = chainInfo(inner);
      const awaited = ts.isAwaitExpression(inner);
      if (methods.includes("json") || (awaited && API_ROOTS.has(root ?? ""))) {
        hits.push({ line: lineOf(node, sf), text: "응답에 바로 건 단언" });
      }
    }
  });
  return hits;
}

// 함수, 메서드, 블록 안에서 선언한 interface 와 type.
/**
 * @param {ts.SourceFile} sf
 * @returns {Hit[]}
 */
function localTypeDecl(sf) {
  /** @type {Hit[]} */
  const hits = [];
  visit(sf, (node) => {
    if (
      isTypeDecl(node) &&
      (ts.isBlock(node.parent) ||
        ts.isCaseClause(node.parent) ||
        ts.isDefaultClause(node.parent))
    ) {
      hits.push({ line: lineOf(node, sf), text: node.name.text });
    }
  });
  return hits;
}

// type X = { ... } 형태의 객체 리터럴 별칭. 객체 타입은 interface 로 쓴다.
/**
 * @param {ts.SourceFile} sf
 * @returns {Hit[]}
 */
function objectTypeAlias(sf) {
  /** @type {Hit[]} */
  const hits = [];
  visit(sf, (node) => {
    if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
      hits.push({ line: lineOf(node, sf), text: node.name.text });
    }
  });
  return hits;
}

const MAX_INLINE_MEMBERS = 3;

// 인라인 객체 타입이 매개변수, 반환 타입, 변수 타입 표기, 제네릭 인수 자리에 있는지 본다.
// 유니온, 교차, 배열, 괄호는 건너뛰고 본다.
/**
 * @param {ts.TypeLiteralNode} literal
 */
function inTypePosition(literal) {
  /** @type {ts.TypeNode} */
  let child = literal;
  let parent = literal.parent;
  while (
    ts.isUnionTypeNode(parent) ||
    ts.isIntersectionTypeNode(parent) ||
    ts.isArrayTypeNode(parent) ||
    ts.isParenthesizedTypeNode(parent)
  ) {
    child = parent;
    parent = parent.parent;
  }
  if (ts.isParameter(parent) || ts.isVariableDeclaration(parent)) {
    return parent.type === child;
  }
  if (ts.isFunctionLike(parent)) return parent.type === child;
  if (
    ts.isTypeReferenceNode(parent) ||
    ts.isExpressionWithTypeArguments(parent) ||
    ts.isCallExpression(parent) ||
    ts.isNewExpression(parent)
  ) {
    return parent.typeArguments?.includes(child) ?? false;
  }
  return false;
}

/**
 * @param {ts.Node} node
 */
const insideTypeDecl = (node) => {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (isTypeDecl(n)) return true;
  }
  return false;
};

// 멤버가 4개 이상인 인라인 객체 타입. 이름 붙인 interface 로 뺀다.
/**
 * @param {ts.SourceFile} sf
 * @returns {Hit[]}
 */
function longInlineObjectType(sf) {
  /** @type {Hit[]} */
  const hits = [];
  visit(sf, (node) => {
    if (
      ts.isTypeLiteralNode(node) &&
      node.members.length > MAX_INLINE_MEMBERS &&
      !insideTypeDecl(node) &&
      inTypePosition(node)
    ) {
      hits.push({
        line: lineOf(node, sf),
        text: `멤버 ${node.members.length}개`,
      });
    }
  });
  return hits;
}

// types.ts 는 타입만 둔다. 런타임 문(상수, 함수, enum 등)은 문장마다 센다.
/**
 * @param {ts.SourceFile} sf
 * @param {string} file
 */
function runtimeInTypesFile(sf, file) {
  if (posix.basename(file) !== "types.ts") return [];
  return sf.statements
    .filter(isRuntimeStatement)
    .map((node) => ({ line: lineOf(node, sf), text: "런타임 문" }));
}

/** @type {Record<string, (sf: ts.SourceFile, file: string) => Hit[]>} */
const SYNTAX_RULES = {
  handContractType,
  lateTypeDecl,
  untypedApiParse,
  localTypeDecl,
  objectTypeAlias,
  longInlineObjectType,
  runtimeInTypesFile,
};

// 도메인 = 아래 루트 바로 밑 첫 폴더 이름. 루트에 바로 놓인 파일은 도메인이 없다.
const DOMAIN_ROOTS = [
  "packages/core/",
  "apps/web/src/lib/",
  "apps/web/src/pages/",
  "apps/web/src/components/",
  "apps/api/_lib/",
  "apps/api/_routes/",
];

/**
 * @param {string} file
 */
function domainOf(file) {
  const root = DOMAIN_ROOTS.find((r) => file.startsWith(r));
  if (root === undefined) return null;
  const rest = file.slice(root.length);
  const slash = rest.indexOf("/");
  return slash < 0 ? null : rest.slice(0, slash);
}

// 다른 도메인의 types.ts 에서 가져오는 import 선언(선언마다 1).
/**
 * @param {ParsedFiles} parsed
 */
function crossDomainTypesImport(parsed) {
  const tracked = new Set(parsed.keys());
  /** @type {Map<string, Hit[]>} */
  const hits = new Map();
  for (const [file, sf] of parsed) {
    const mine = domainOf(file);
    if (mine === null) continue;
    for (const node of sf.statements) {
      if (
        !ts.isImportDeclaration(node) ||
        node.importClause === undefined ||
        !ts.isStringLiteral(node.moduleSpecifier)
      ) {
        continue;
      }
      const target = resolveImport(file, node.moduleSpecifier.text, tracked);
      if (target === null || posix.basename(target) !== "types.ts") continue;
      const theirs = domainOf(target);
      if (theirs === null || theirs === mine) continue;
      const list = hits.get(file) ?? [];
      list.push({ line: lineOf(node, sf), text: node.moduleSpecifier.text });
      hits.set(file, list);
    }
  }
  return hits;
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
    .filter((f) =>
      /^(apps\/web\/src|apps\/api|api|packages\/(shared|core))\//.test(f),
    )
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .filter((f) => !EXEMPT.some((re) => re.test(f)));
}

/**
 * @param {string} root
 * @returns {Hits}
 */
export function scan(root) {
  const files = targetFiles(root);
  const parsed = new Map(
    files.map((f) => [f, parse(f, readFileSync(join(root, f), "utf8"))]),
  );
  const importers = buildImporters(parsed);
  const graphRules = {
    sharedTypeOutsideTypesFile: sharedTypeOutsideTypesFile(parsed, importers),
    singleUseExportedType: singleUseExportedType(parsed, importers),
    crossDomainTypesImport: crossDomainTypesImport(parsed),
  };
  /** @type {Hits} */
  const hits = {};
  for (const [file, sf] of parsed) {
    /** @type {Record<string, Hit[]>} */
    const found = {};
    for (const [category, rule] of Object.entries(SYNTAX_RULES)) {
      const list = rule(sf, file);
      if (list.length > 0) found[category] = list;
    }
    for (const [category, byFile] of Object.entries(graphRules)) {
      const list = byFile.get(file);
      if (list !== undefined) found[category] = list;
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
/**
 * @param {Hits} hits
 */
function toCounts(hits) {
  /** @type {Counts} */
  const counts = {};
  for (const file of Object.keys(hits).sort()) {
    for (const category of CATEGORIES) {
      const n =
        /** @type {Record<string, Hit[]>} */ (hits[file])[category]?.length ??
        0;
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
