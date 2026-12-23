// 저장소 폴더와 패키지 사이의 import 방향 가드.
// packages/shared 는 브라우저와 서버가 함께 쓰는 계약 층, packages/core 는 둘이 함께 쓰는 순수 로직이다.
// apps/web 과 서버(apps/api, 루트 api/ 진입 파일)는 서로를 읽지 않는다. 이 폴더들의 모듈 지정자에는 상대 경로가 없다.
// 패키지 사이는 @winning/<pkg>/, 패키지 안쪽은 @/, #api/, #shared/, #core/ 별칭으로 읽는다.
// 양쪽을 함께 읽어 대조하는 테스트는 tests/ 에 둔다.
// 경로를 변수로 조립해 읽는 코드는 검사 대상이 아니다.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript-api";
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

const WEB_PKG = "apps/web";
const WEB = "apps/web/src";
const API = "apps/api";
const ENTRY = "api";
const SHARED = "packages/shared";
const CORE = "packages/core";
/** 서버 코드. 본문(apps/api)과 루트의 Vercel 진입 파일(api/). */
const SERVER = [API, ENTRY];
const CODE = [WEB, ...SERVER, SHARED, CORE];
/** apps, packages 밖에서 그 코드를 읽는 폴더. */
const OUTSIDE = ["scripts", "tests", "supabase"];

interface Manifest {
  name: string;
  imports?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** 저장소 기준 폴더("." 은 루트)와 그 package.json. */
const manifests = new Map<string, Manifest>(
  [
    ".",
    ...["apps", "packages"].flatMap((parent) =>
      readdirSync(join(ROOT, parent)).map((name) => join(parent, name)),
    ),
  ]
    .filter((dir) => existsSync(join(ROOT, dir, "package.json")))
    .map((dir) => [
      dir,
      JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")),
    ]),
);

/** 지정자 접두사와 그것이 가리키는 저장소 기준 폴더. */
const PREFIXES: [string, string][] = [
  ["@/", WEB],
  ...[...manifests]
    .filter(([dir]) => dir !== ".")
    .flatMap(([dir, { name, imports }]): [string, string][] => [
      [`${name}/`, dir],
      ...Object.entries(imports ?? {}).map(([key, value]): [string, string] => [
        key.replace("*", ""),
        join(dir, value.replace("*", "")),
      ]),
    ]),
];

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      if (entry.name === "node_modules" || entry.name === "dist") return [];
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
  for (const [prefix, dir] of PREFIXES) {
    if (specifier.startsWith(prefix)) {
      return join(dir, specifier.slice(prefix.length));
    }
  }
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
  if (/^(apps|packages|api)\/\S+\.(ts|tsx|js|mjs|json|css|sql)$/.test(text)) {
    return text;
  }
  const parent = node.parent;
  if (
    !ts.isCallExpression(parent) ||
    !/(^|\.)(join|resolve)$/.test(parent.expression.getText()) ||
    !/^(apps|packages|api)(\/|$)/.test(text)
  ) {
    return null;
  }
  // join(root, "apps", "web") 처럼 나눠 쓴 조각은 이어서 읽는다.
  const args = parent.arguments.slice(
    parent.arguments.indexOf(node as ts.Expression),
  );
  return join(...args.map((arg) => literalText(arg) ?? "*"));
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
const inside = (path: string | null, dirs: string[]) =>
  path !== null &&
  dirs.some((dir) => path === dir || path.startsWith(`${dir}/`));

const parsed = new Map<string, Source>(
  ["apps", "packages", ENTRY, ...OUTSIDE]
    .flatMap(sourceFiles)
    .filter((file) => file !== SELF)
    .map((file) => [file, parse(file)]),
);

/** dirs 안의 검사 대상 파일. 어느 폴더든 대상이 0개면 검사가 죽은 것이라 실패한다. */
function filesIn(
  dirs: string[],
  include: (file: string) => boolean = () => true,
): string[] {
  return dirs.flatMap((dir) => {
    const files = [...parsed.keys()].filter(
      (file) => inside(file, [dir]) && include(file),
    );
    expect(files.length, `${dir} 의 검사 대상 파일 수`).toBeGreaterThan(0);
    return files;
  });
}

/** dirs 안 파일의 참조 중 조건에 걸리는 것을 "파일 -> 지정자" 로 모은다. */
function violations(
  dirs: string[],
  match: (reference: Reference, file: string) => boolean,
  {
    from = "references",
    include,
  }: {
    from?: "references" | "paths";
    include?: (file: string) => boolean;
  } = {},
): string[] {
  return filesIn(dirs, include).flatMap((file) =>
    (parsed.get(file) as Source)[from]
      .filter((reference) => match(reference, file))
      .map((reference) => `${file} -> ${reference.specifier}`),
  );
}

const reaches = (dirs: string[]) => (reference: Reference) =>
  inside(reference.path, dirs);

describe("웹과 서버는 서로를 읽지 않는다", () => {
  test("서버는 apps/web 을 import 하지 않는다", () => {
    expect(violations(SERVER, reaches([WEB_PKG]))).toEqual([]);
  });

  test("apps/web/src 는 서버를 import 하지 않는다", () => {
    expect(violations([WEB], reaches(SERVER))).toEqual([]);
  });

  test("서버는 apps/web 파일을 경로 문자열로 읽지 않는다", () => {
    expect(violations(SERVER, reaches([WEB]), { from: "paths" })).toEqual([]);
  });

  test("apps/web/src 는 서버 파일을 경로 문자열로 읽지 않는다", () => {
    expect(violations([WEB], reaches(SERVER), { from: "paths" })).toEqual([]);
  });

  test("web, 서버, shared, core 는 tests/ 를 읽지 않는다", () => {
    expect(violations(CODE, reaches(["tests"]))).toEqual([]);
  });
});

/** CSS 파일의 @import 대상. 주석은 지정자가 아니다. */
const cssImports = (dir: string): [string, string][] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter(
      (name) =>
        name.endsWith(".css") && !/(^|\/)(node_modules|dist)\//.test(name),
    )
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

describe("apps 는 서로를 패키지로 import 하지 않는다", () => {
  const named = (name: string) => (reference: Reference) =>
    new RegExp(`^@winning/${name}($|/)`).test(reference.specifier);

  test("apps/web 은 @winning/api 를 import 하지 않는다", () => {
    expect(violations([WEB_PKG], named("api"))).toEqual([]);
  });

  test("apps/api 는 @winning/web 을 import 하지 않는다", () => {
    expect(violations([API], named("web"))).toEqual([]);
  });
});

describe("상대 모듈 지정자는 없다", () => {
  test("web, 서버, shared, core 의 모듈 지정자는 . 으로 시작하지 않는다", () => {
    expect(
      violations(
        CODE,
        ({ specifier, url }) => !url && specifier.startsWith("."),
      ),
    ).toEqual([]);
  });

  test("CSS @import 도 . 으로 시작하지 않는다", () => {
    const found = CODE.flatMap(cssImports);
    // CSS 가 없는 폴더(서버, shared, core)가 있어 파일 수는 합으로 센다.
    expect(new Set(found.map(([file]) => file)).size).toBeGreaterThan(0);
    expect(found.filter(([, specifier]) => specifier.startsWith("."))).toEqual(
      [],
    );
  });
});

describe("패키지 밖 폴더", () => {
  test("scripts, tests, supabase 는 apps, packages 를 상대 경로로 읽지 않는다", () => {
    expect(
      violations(
        OUTSIDE,
        ({ specifier, path, url }) =>
          !url &&
          specifier.startsWith(".") &&
          inside(path, ["apps", "packages"]),
      ),
    ).toEqual([]);
  });
});

describe("별칭", () => {
  test("package.json imports 는 패키지마다 자기 별칭 하나다", () => {
    expect(manifests.size).toBeGreaterThan(0);
    expect(
      Object.fromEntries(
        [...manifests].map(([dir, { imports }]) => [dir, imports ?? {}]),
      ),
    ).toEqual({
      ".": {},
      "apps/api": { "#api/*": "./*" },
      "apps/web": {},
      "packages/core": { "#core/*": "./*" },
      "packages/shared": { "#shared/*": "./*" },
    });
  });

  test("package.json imports 는 자기 폴더 밖을 가리키지 않는다", () => {
    expect(manifests.size).toBeGreaterThan(0);
    expect(
      [...manifests].flatMap(([dir, { imports }]) =>
        Object.values(imports ?? {})
          .filter((to) => !to.startsWith("./") || to.split("/").includes(".."))
          .map((to) => `${dir} -> ${to}`),
      ),
    ).toEqual([]);
  });

  const ALL = [WEB_PKG, ...SERVER, SHARED, CORE];
  const outside = (prefix: string, dir: string) =>
    violations(
      ALL,
      ({ specifier }, file) =>
        specifier.startsWith(prefix) && !inside(file, [dir]),
    );

  test("#api/ 는 apps/api 안에서만 쓴다", () => {
    expect(outside("#api/", API)).toEqual([]);
  });

  test("#shared/ 는 packages/shared 안에서만 쓴다", () => {
    expect(outside("#shared/", SHARED)).toEqual([]);
  });

  test("#core/ 는 packages/core 안에서만 쓴다", () => {
    expect(outside("#core/", CORE)).toEqual([]);
  });

  test("@/ 는 apps/web 안에서만 쓴다", () => {
    expect(outside("@/", WEB_PKG)).toEqual([]);
  });

  test("별칭 지정자에는 . 이나 .. 경로 조각이 없다", () => {
    expect(
      violations(
        CODE,
        ({ specifier }) =>
          /^(@\/|@winning\/|#(shared|core|api)\/)/.test(specifier) &&
          /\/\.\.?(\/|$)/.test(specifier),
      ),
    ).toEqual([]);
  });

  test("web, 서버, core 는 다른 패키지로 가는 상대 경로를 쓰지 않는다", () => {
    const relativeTo =
      (dirs: string[]) =>
      ({ specifier, path, url }: Reference) =>
        !url && specifier.startsWith(".") && inside(path, dirs);
    expect(violations([WEB, ...SERVER], relativeTo([SHARED, CORE]))).toEqual(
      [],
    );
    expect(violations([CORE], relativeTo([SHARED]))).toEqual([]);
  });

  test("# 과 @winning/ 지정자는 .js 로 끝난다", () => {
    expect(
      violations(
        CODE,
        ({ specifier, url }) =>
          !url &&
          /^(#|@winning\/[^/]+\/)/.test(specifier) &&
          !/\.(js|json)$/.test(specifier),
      ),
    ).toEqual([]);
  });
});

describe("shared, core 가 읽을 수 있는 것", () => {
  const banned = /^(@\/|react($|\/)|react-dom|node:|@supabase\/)/;
  const notTest = (file: string) => !isTest(file);
  const bannedIn = (dir: string) =>
    violations([dir], ({ specifier }) => banned.test(specifier), {
      include: notTest,
    });

  test("shared 는 shared 밖의 저장소 파일을 읽지 않는다", () => {
    expect(
      violations(
        [SHARED],
        ({ path }) => path !== null && !inside(path, [SHARED]),
        { include: notTest },
      ),
    ).toEqual([]);
  });

  test("core 는 web, 서버를 읽지 않는다", () => {
    expect(violations([CORE], reaches([WEB_PKG, ...SERVER]))).toEqual([]);
  });

  test("shared, core 는 @/, React, Node 전용 모듈, DB 클라이언트를 쓰지 않는다", () => {
    expect(bannedIn(SHARED)).toEqual([]);
    expect(bannedIn(CORE)).toEqual([]);
  });

  const imports = (names: string, dirs: string[]) => (reference: Reference) =>
    new RegExp(`^@winning/(${names})($|/)`).test(reference.specifier) ||
    reaches(dirs)(reference);

  test("packages 는 @winning/api, @winning/web 을 import 하지 않는다", () => {
    expect(
      violations([SHARED, CORE], imports("api|web", [API, WEB_PKG])),
    ).toEqual([]);
  });

  test("shared 는 @winning/core 를 import 하지 않는다", () => {
    expect(violations([SHARED], imports("core", [CORE]))).toEqual([]);
  });

  test("core 는 process.env 를 읽지 않는다", () => {
    expect(
      filesIn([CORE], notTest).filter(
        (file) => parsed.get(file)?.readsProcessEnv,
      ),
    ).toEqual([]);
  });
});

describe("자기 package.json 에 적힌 외부 패키지만 import 한다", () => {
  const isTestFile = (file: string) =>
    /\.(test|testkit)\.|[tT]est(Kit|Utils|Helpers|Router)\.tsx?$/.test(file);
  const isExternal = (specifier: string) =>
    !/^[.#]|^@\//.test(specifier) && !isBuiltin(specifier);
  const packageName = (specifier: string) =>
    specifier
      .split("/")
      .slice(0, specifier.startsWith("@") ? 2 : 1)
      .join("/");
  const workspaces = [...manifests].filter(([dir]) => dir !== ".");

  test("루트 api/ 진입 파일은 @winning/api 만 import 한다", () => {
    expect(
      violations(
        [ENTRY],
        ({ specifier }) =>
          isExternal(specifier) && packageName(specifier) !== "@winning/api",
      ),
    ).toEqual([]);
  });

  test("apps/*, packages/* 의 테스트가 아닌 파일", () => {
    expect(workspaces.length).toBeGreaterThan(0);
    expect(
      workspaces.flatMap(([dir, { dependencies, devDependencies }]) => {
        const listed = { ...dependencies, ...devDependencies };
        const undeclared = (specifier: string) =>
          isExternal(specifier) &&
          !Object.hasOwn(listed, packageName(specifier));
        return [
          ...violations(
            [dir],
            ({ specifier, url }) => !url && undeclared(specifier),
            { include: (file) => !isTestFile(file) },
          ),
          ...cssImports(dir)
            .filter(([, specifier]) => undeclared(specifier))
            .map(([file, specifier]) => `${file} -> ${specifier}`),
        ];
      }),
    ).toEqual([]);
  });
});
