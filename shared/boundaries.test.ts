// 저장소 폴더 사이의 import 방향 가드.
// shared/ 는 브라우저와 서버가 함께 쓰는 계약 층, core/ 는 둘이 함께 쓰는 순수 로직이다.
// src/ 와 api/ 는 서로를 읽지 않고, 둘 다 shared/, core/ 는 #shared, #core 별칭으로 읽는다.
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

const ROOT = resolve(import.meta.dirname, "..");
const SOURCE = /\.(ts|tsx|js|jsx|mjs)$/;
const SELF = "shared/boundaries.test.ts";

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
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return source;
}

const isTest = (file: string) => /\.(test|testkit)\./.test(file);
const inside = (path: string | null, dirs: string) =>
  path !== null && new RegExp(`^(${dirs})(/|$)`).test(path);

const parsed = new Map<string, Source>(
  ["src", "api", "shared", "core"]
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

describe("shared/, core/ 는 별칭으로 읽는다", () => {
  test("package.json imports 는 #shared/* 와 #core/* 둘이다", () => {
    expect(IMPORTS).toEqual({
      "#shared/*": "./shared/*",
      "#core/*": "./core/*",
    });
  });

  test("별칭 지정자에는 . 이나 .. 경로 조각이 없다", () => {
    expect(
      violations(
        "src|api|shared|core",
        ({ specifier }) =>
          /^(@\/|#(shared|core)\/)/.test(specifier) &&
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
    expect(violations("core", relativeTo("shared"))).toEqual([]);
  });

  test("shared/, core/ 의 상대 import 와 별칭은 .js 로 끝난다", () => {
    expect(
      violations(
        "src|api|shared|core",
        ({ specifier, path, url }, file) =>
          !url &&
          (/^#(shared|core)\//.test(specifier) ||
            (specifier.startsWith(".") && inside(file, "shared|core"))) &&
          inside(path, "shared|core") &&
          !/\.(js|json)$/.test(specifier),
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
        "shared",
        ({ path }, file) =>
          !isTest(file) && path !== null && !inside(path, "shared"),
      ),
    ).toEqual([]);
  });

  test("core/ 는 src/, api/ 를 읽지 않는다", () => {
    expect(violations("core", reaches("src|api"))).toEqual([]);
  });

  test("shared/, core/ 는 @/, React, Node 전용 모듈, DB 클라이언트를 쓰지 않는다", () => {
    expect(bannedIn("shared")).toEqual([]);
    expect(bannedIn("core")).toEqual([]);
  });

  test("core/ 는 process.env 를 읽지 않는다", () => {
    expect(
      filesIn("core").filter(
        (file) => !isTest(file) && parsed.get(file)?.readsProcessEnv,
      ),
    ).toEqual([]);
  });
});
