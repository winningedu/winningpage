// 저장소 폴더 사이의 import 방향 가드.
// shared/ 는 브라우저와 서버가 함께 쓰는 계약 층, core/ 는 둘이 함께 쓰는 순수 로직이다.
// src/ 와 api/ 는 서로를 읽지 않는다. 네 폴더의 모듈 지정자에는 상대 경로가 없다.
// shared/, core/, api/ 는 #shared, #core, #api 별칭으로, src/ 는 @/ 별칭으로 읽는다.
// #api/ 는 api/ 안에서만, @/ 는 src/ 안에서만 쓴다.
// 양쪽을 함께 읽어 대조하는 테스트는 tests/ 에 둔다.
// 경로를 변수로 조립해 읽는 코드는 검사 대상이 아니다.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

interface Reference {
  specifier: string;
  /** 저장소 기준 경로. 패키지 지정자면 null. */
  path: string | null;
  url?: boolean;
}

interface Source {
  references: Reference[];
  /** 모듈 지정자가 아닌 문자열 중 저장소 경로로 읽히는 것. */
  paths: Reference[];
  readsProcessEnv: boolean;
}

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE = /\.(ts|tsx|js|jsx|mjs)$/;
const SELF = "packages/shared/boundaries.test.ts";

const IMPORTS: Record<string, string> = JSON.parse(
  readFileSync(join(ROOT, "package.json"), "utf8"),
).imports;

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return SOURCE.test(entry.name) ? [path] : [];
    },
  );
}

const fromFile = (file: string, path: string) =>
  relative(ROOT, resolve(ROOT, dirname(file), path));

/** 모듈 지정자가 가리키는 저장소 기준 경로. 패키지면 null. */
function target(file: string, specifier: string): string | null {
  for (const [key, value] of Object.entries(IMPORTS)) {
    const prefix = key.replace("*", "");
    if (specifier.startsWith(prefix)) {
      return join(value.replace("*", ""), specifier.slice(prefix.length));
    }
  }
  if (specifier.startsWith("@/")) return join("src", specifier.slice(2));
  if (!specifier.startsWith(".")) return null;
  return fromFile(file, specifier);
}

/** import, export from, import(), import 타입, vi.*(), new URL() 의 첫 문자열 인수. */
function specifierNode(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return node.argument.literal;
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    const isModuleCall =
      callee.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isPropertyAccessExpression(callee) &&
        callee.expression.getText() === "vi");
    return isModuleCall ? node.arguments[0] : undefined;
  }
  if (ts.isNewExpression(node) && node.expression.getText() === "URL") {
    return node.arguments?.[0];
  }
  return undefined;
}

/** 문자열 또는 템플릿의 글자. 템플릿 자리 표시자는 * 로 둔다. */
function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return [
      node.head.text,
      ...node.templateSpans.map((s) => s.literal.text),
    ].join("*");
  }
  return null;
}

/** 문자열이 저장소 파일 경로를 가리키면 그 저장소 기준 경로. */
function repoPath(file: string, node: ts.Node, text: string): string | null {
  if (/^\.\.?\//.test(text)) return fromFile(file, text);
  if (/^(src|api)\/\S+\.(ts|tsx|js|mjs|json|css|sql)$/.test(text)) return text;
  const parent = node.parent;
  const isPathSegment =
    ts.isCallExpression(parent) &&
    /(^|\.)(join|resolve)$/.test(parent.expression.getText());
  return isPathSegment && /^(src|api)(\/|$)/.test(text) ? text : null;
}

function parse(file: string): Source {
  const sourceFile = ts.createSourceFile(
    file,
    readFileSync(join(ROOT, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const source: Source = {
    references: [],
    paths: [],
    readsProcessEnv: false,
  };
  const specifierNodes = new Set<ts.Node>();
  const visit = (node: ts.Node) => {
    const found = specifierNode(node);
    const foundText = found && literalText(found);
    if (found && foundText) {
      specifierNodes.add(found);
      // new URL("x", import.meta.url) 는 별칭이 없는 파일 경로다.
      const path = ts.isNewExpression(node)
        ? repoPath(file, found, foundText)
        : target(file, foundText);
      source.references.push({
        specifier: foundText,
        path,
        url: ts.isNewExpression(node),
      });
    }
    if (!specifierNodes.has(node)) {
      const text = literalText(node);
      const path = text ? repoPath(file, node, text) : null;
      if (text && path) source.paths.push({ specifier: text, path });
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.getText() === "process.env"
    ) {
      source.readsProcessEnv = true;
    }
    // forEachChild 는 JSDoc 을 건너뛴다. JSDoc 의 import() 타입도 지정자다.
    for (const doc of (node as { jsDoc?: ts.Node[] }).jsDoc ?? []) visit(doc);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return source;
}

const isTest = (file: string) => /\.(test|testkit)\./.test(file);
const inside = (path: string | null, dirs: string) =>
  path !== null && new RegExp(`^(${dirs})(/|$)`).test(path);

const parsed = new Map<string, Source>(
  ["src", "api", "packages/shared", "packages/core"]
    .flatMap(sourceFiles)
    .filter((file) => file !== SELF)
    .map((file) => [file, parse(file)]),
);

const filesIn = (dirs: string) =>
  [...parsed.keys()].filter((file) => inside(file, dirs));

/** dirs 안 파일의 참조 중 조건에 걸리는 것을 "파일 -> 지정자" 로 모은다. */
function violations(
  dirs: string,
  match: (reference: Reference, file: string) => boolean,
  from: "references" | "paths" = "references",
): string[] {
  return filesIn(dirs).flatMap((file) =>
    (parsed.get(file) as Source)[from]
      .filter((reference) => match(reference, file))
      .map((reference) => `${file} -> ${reference.specifier}`),
  );
}

const reaches = (dirs: string) => (reference: Reference) =>
  inside(reference.path, dirs);

describe("src/ 와 api/ 는 서로를 읽지 않는다", () => {
  test("api/ 에서 src/ import 는 0 이다", () => {
    expect(violations("api", reaches("src"))).toEqual([]);
  });

  test("src/ 에서 api/ import 는 0 이다", () => {
    expect(violations("src", reaches("api"))).toEqual([]);
  });

  test("api/ 는 src/ 파일을 경로 문자열로 읽지 않는다", () => {
    expect(violations("api", reaches("src"), "paths")).toEqual([]);
  });

  test("src/ 는 api/ 파일을 경로 문자열로 읽지 않는다", () => {
    expect(violations("src", reaches("api"), "paths")).toEqual([]);
  });

  test("src/, api/, shared/, core/ 는 tests/ 를 읽지 않는다", () => {
    expect(violations("src|api|shared|core", reaches("tests"))).toEqual([]);
  });
});

/** CSS 파일의 @import 대상. 주석은 지정자가 아니다. */
const cssImports = (dir: string): [string, string][] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".css"))
    .flatMap((name) => {
      const file = join(dir, name);
      const text = readFileSync(join(ROOT, file), "utf8").replace(
        /\/\*[\s\S]*?\*\//g,
        "",
      );
      return [
        ...text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"');\s]+)/g),
      ].map((match): [string, string] => [file, match[1] as string]);
    });

describe("상대 모듈 지정자는 없다", () => {
  test("src/, api/, shared/, core/ 의 모듈 지정자는 . 으로 시작하지 않는다", () => {
    expect(
      violations(
        "src|api|shared|core",
        ({ specifier, url }) => !url && specifier.startsWith("."),
      ),
    ).toEqual([]);
  });

  test("CSS @import 도 . 으로 시작하지 않는다", () => {
    expect(
      ["src", "api", "packages/shared", "packages/core"]
        .flatMap(cssImports)
        .filter(([, specifier]) => specifier.startsWith(".")),
    ).toEqual([]);
  });
});

describe("별칭", () => {
  test("package.json imports 는 #shared/*, #core/*, #api/* 셋이다", () => {
    expect(IMPORTS).toEqual({
      "#shared/*": "./shared/*",
      "@winning/core/*": "./core/*",
      "@winning/api/*": "./api/*",
    });
  });

  const outside = (prefix: string, dir: string) =>
    violations(
      "src|api|shared|core",
      ({ specifier }, file) =>
        specifier.startsWith(prefix) && !inside(file, dir),
    );

  test("@winning/api/ 는 api/ 안에서만 쓴다", () => {
    expect(outside("@winning/api/", "api")).toEqual([]);
  });

  test("@/ 는 src/ 안에서만 쓴다", () => {
    expect(outside("@/", "src")).toEqual([]);
  });

  test("별칭 지정자에는 . 이나 .. 경로 조각이 없다", () => {
    expect(
      violations(
        "src|api|shared|core",
        ({ specifier }) =>
          /^(@\/|#(shared|core|api)\/)/.test(specifier) &&
          /\/\.\.?(\/|$)/.test(specifier),
      ),
    ).toEqual([]);
  });

  test("src/, api/ 는 shared/, core/ 로 가는 상대 경로를 쓰지 않는다", () => {
    const relativeTo =
      (dirs: string) =>
      ({ specifier, path, url }: Reference) =>
        !url && specifier.startsWith(".") && inside(path, dirs);
    expect(violations("src|api", relativeTo("shared|core"))).toEqual([]);
    expect(violations("packages/core", relativeTo("packages/shared"))).toEqual(
      [],
    );
  });

  test("# 별칭 지정자는 .js 로 끝난다", () => {
    expect(
      violations(
        "src|api|shared|core",
        ({ specifier, url }) =>
          !url && specifier.startsWith("#") && !/\.(js|json)$/.test(specifier),
      ),
    ).toEqual([]);
  });
});

describe("shared/, core/ 가 읽을 수 있는 것", () => {
  const banned = /^(@\/|react($|\/)|react-dom|node:|@supabase\/)/;
  const bannedIn = (dir: string) =>
    violations(
      dir,
      ({ specifier }, file) => !isTest(file) && banned.test(specifier),
    );

  test("shared/ 는 shared/ 밖의 저장소 파일을 읽지 않는다", () => {
    expect(
      violations(
        "packages/shared",
        ({ path }, file) =>
          !isTest(file) && path !== null && !inside(path, "packages/shared"),
      ),
    ).toEqual([]);
  });

  test("core/ 는 src/, api/ 를 읽지 않는다", () => {
    expect(violations("packages/core", reaches("src|api"))).toEqual([]);
  });

  test("shared/, core/ 는 @/, React, Node 전용 모듈, DB 클라이언트를 쓰지 않는다", () => {
    expect(bannedIn("packages/shared")).toEqual([]);
    expect(bannedIn("packages/core")).toEqual([]);
  });

  test("core/ 는 process.env 를 읽지 않는다", () => {
    expect(
      filesIn("packages/core").filter(
        (file) => !isTest(file) && parsed.get(file)?.readsProcessEnv,
      ),
    ).toEqual([]);
  });
});
