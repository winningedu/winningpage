import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { targetFiles } from "./check-type-placement.mjs";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "check-type-placement.mjs",
);

/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "type-placement-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

// 픽스처 파일을 쓰고 git에 올린다(스크립트는 git ls-files 로 대상을 고른다).
/**
 * @param {string} path
 * @param {string} content
 */
function put(path, content) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  execFileSync("git", ["add", path], { cwd: root });
}

/**
 * @param {...string} args
 */
function run(...args) {
  const r = spawnSync("node", [script, "--root", root, ...args], {
    encoding: "utf8",
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/**
 * @param {Record<string, Record<string, number>>} obj
 */
function setBaseline(obj) {
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(
    join(root, "scripts/type-placement.baseline.json"),
    `${JSON.stringify(obj, null, 2)}\n`,
  );
}

// --update 로 baseline을 만들어 파일별 분류 수를 읽는다.
/**
 * @returns {Record<string, Record<string, number>>}
 */
function counts() {
  expect(run("--update").code).toBe(0);
  return JSON.parse(
    readFileSync(join(root, "scripts/type-placement.baseline.json"), "utf8"),
  );
}

// 한 분류만 남긴 파일별 수.
/**
 * @param {string} category
 */
function countsOf(category) {
  /** @type {Record<string, Record<string, number>>} */
  const out = {};
  for (const [file, c] of Object.entries(counts())) {
    if (c[category] !== undefined) out[file] = { [category]: c[category] };
  }
  return out;
}

// sharedTypeOutsideTypesFile 에 걸린 파일 목록.
function sharedFiles() {
  return Object.entries(counts())
    .filter(([, c]) => c.sharedTypeOutsideTypesFile !== undefined)
    .map(([f]) => f);
}

describe("check-type-placement handContractType", () => {
  test("api 의 Body 로 끝나는 interface 선언은 baseline에 없으면 실패한다", () => {
    put("apps/api/_routes/a.ts", "interface ABody {\n  a: string;\n}\n");
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("apps/api/_routes/a.ts");
    expect(r.out).toContain("handContractType");
  });

  test.each([
    ["interface A { a: string }"],
    ["export interface A { a: string }"],
    ["type A = { a: string };"],
    ["export type A = { a: string };"],
  ])("shared 에서는 이름과 상관없이 손으로 쓴 타입을 센다: %s", (code) => {
    put("packages/shared/x/contract.ts", `${code}\n`);
    expect(countsOf("handContractType")).toEqual({
      "packages/shared/x/contract.ts": { handContractType: 1 },
    });
  });

  test.each([
    ["Request"],
    ["Response"],
    ["Body"],
    ["Payload"],
    ["Query"],
    ["Params"],
    ["Dto"],
    ["Result"],
    ["View"],
    ["Row"],
  ])("api 에서는 이름이 %s 로 끝나는 손 타입을 센다", (suffix) => {
    put(
      "apps/api/_lib/a.ts",
      `interface Foo${suffix} { a: 1 }\ntype Bar${suffix} = { a: 1 };\n`,
    );
    expect(countsOf("handContractType")).toEqual({
      "apps/api/_lib/a.ts": { handContractType: 2 },
    });
  });

  test("api 의 다른 이름 내부 타입과 파생 타입은 세지 않는다", () => {
    put(
      "apps/api/_lib/a.ts",
      'interface Helper { a: 1 }\ntype Ctx = { a: 1 };\ntype FooBody = z.output<typeof s>;\ntype Bar = "a" | "b";\ntype BodyX = { a: 1 };\n',
    );
    expect(countsOf("handContractType")).toEqual({});
  });

  test.each([
    ["apps/web/src/pages/x/api.ts"],
    ["apps/web/src/pages/x/queries.ts"],
    ["apps/web/src/pages/x/adminApi.ts"],
    ["apps/web/src/pages/x/PayloadMap.ts"],
    ["apps/web/src/pages/x/buildPayload.tsx"],
  ])("src 의 %s 에서는 이름과 상관없이 손 타입을 센다", (file) => {
    put(file, "interface A { a: string }\ntype B = { b: string };\n");
    expect(countsOf("handContractType")).toEqual({
      [file]: { handContractType: 2 },
    });
  });

  test.each([
    ["apps/web/src/pages/x/types.ts"],
    ["apps/web/src/pages/x/formTypes.ts"],
    ["apps/web/src/pages/x/domaintypes.ts"],
  ])("src 의 %s 는 Request 류 이름만 센다", (file) => {
    put(
      file,
      "interface Foo { a: 1 }\ntype State = { a: 1 };\ninterface FooResponse { a: 1 }\ntype SaveBody = { a: 1 };\n",
    );
    expect(countsOf("handContractType")).toEqual({
      [file]: { handContractType: 2 },
    });
  });

  test("src 의 다른 파일은 이름이 Request 류로 끝나는 손 타입만 센다", () => {
    put(
      "apps/web/src/pages/x/Panel.tsx",
      "interface PanelProps { a: 1 }\ntype State = { a: 1 };\ninterface SaveRequest { a: 1 }\ntype GetResponse = { a: 1 };\ntype SaveBody = { a: 1 };\ntype XPayload = { a: 1 };\ntype XQuery = { a: 1 };\ntype XParams = { a: 1 };\ntype XDto = { a: 1 };\ntype XResult = { a: 1 };\ntype XView = { a: 1 };\ntype XRow = { a: 1 };\n",
    );
    expect(countsOf("handContractType")).toEqual({
      "apps/web/src/pages/x/Panel.tsx": { handContractType: 7 },
    });
  });

  test.each([
    ["type A = z.output<typeof schema>;"],
    ["type A = typeof value;"],
    ['type A = "a" | "b";'],
    ["type A = B & C;"],
    ['export type { A } from "../../shared/x/contract.js";'],
  ])("파생 타입은 shared 에서도 세지 않는다: %s", (code) => {
    put("packages/shared/x/contract.ts", `${code}\n`);
    expect(countsOf("handContractType")).toEqual({});
  });

  test("테스트, 선언 파일, database.types.ts, 다른 최상위 폴더는 세지 않는다", () => {
    const code = "interface ABody { a: string }\n";
    put("apps/api/_routes/a.test.ts", code);
    put("apps/web/src/pages/x/api.test.ts", code);
    put("apps/api/_routes/a.d.ts", code);
    put("packages/shared/x/a.test.ts", code);
    put("packages/core/db/database.types.ts", code);
    put("scripts/api.ts", code);
    expect(countsOf("handContractType")).toEqual({});
  });
});

describe("check-type-placement 루트 api/ 진입 파일", () => {
  test("루트 api/ 에도 api 계약 이름 규칙을 적용한다", () => {
    put("api/a.ts", "interface ABody {\n  a: 1;\n}\n");
    expect(countsOf("handContractType")).toEqual({
      "api/a.ts": { handContractType: 1 },
    });
  });
});

describe("check-type-placement baseline", () => {
  test("baseline 이하면 통과하고 초과하면 실패하며, 줄어들면 갱신 힌트를 낸다", () => {
    put(
      "apps/api/_routes/a.ts",
      "interface ABody { a: 1 }\ninterface BBody { b: 1 }\n",
    );
    setBaseline({ "apps/api/_routes/a.ts": { handContractType: 2 } });
    const equal = run();
    expect(equal.code).toBe(0);
    expect(equal.out).not.toContain("--update");

    setBaseline({ "apps/api/_routes/a.ts": { handContractType: 1 } });
    const over = run();
    expect(over.code).toBe(1);
    expect(over.out).toContain(
      "apps/api/_routes/a.ts: handContractType 2 (baseline 1)",
    );

    setBaseline({ "apps/api/_routes/a.ts": { handContractType: 3 } });
    const under = run();
    expect(under.code).toBe(0);
    expect(under.out).toContain("--update");
  });

  test("파일이 사라진 baseline 항목은 줄어든 것으로 본다", () => {
    setBaseline({ "apps/web/src/gone/api.ts": { handContractType: 1 } });
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("--update");
  });

  test("--update는 0이 아닌 항목만 정렬해서 쓰고 다시 돌려도 같다", () => {
    put("apps/api/_routes/b.ts", "interface ABody { a: 1 }\n");
    put(
      "apps/api/_routes/a.ts",
      "interface ABody { a: 1 }\ninterface BBody { b: 1 }\n",
    );
    put("apps/api/_routes/clean.ts", "export const a = 1;\n");
    expect(run("--update").code).toBe(0);
    const path = join(root, "scripts/type-placement.baseline.json");
    const first = readFileSync(path, "utf8");
    expect(first).toBe(
      `${JSON.stringify(
        {
          "apps/api/_routes/a.ts": { handContractType: 2 },
          "apps/api/_routes/b.ts": { handContractType: 1 },
        },
        null,
        2,
      )}\n`,
    );
    expect(run("--update").code).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(first);
    expect(run().code).toBe(0);
  });

  test("통과해도 분류별 합계를 항상 출력한다", () => {
    put("apps/api/_routes/a.ts", "interface ABody { a: 1 }\n");
    setBaseline({ "apps/api/_routes/a.ts": { handContractType: 1 } });
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/handContractType:\s+1\b/);
  });
});

describe("check-type-placement lateTypeDecl", () => {
  test("첫 런타임 문 뒤의 interface 와 type 선언을 센다", () => {
    put(
      "apps/web/src/lib/a.ts",
      'import { x } from "./x";\n\nconst a = x;\n\ninterface A {\n  a: 1;\n}\nexport type B = string;\n',
    );
    expect(countsOf("lateTypeDecl")).toEqual({
      "apps/web/src/lib/a.ts": { lateTypeDecl: 2 },
    });
  });

  test("런타임 문 앞의 타입과 import, export 선언은 세지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      'import { x } from "./x";\nexport type { Y } from "./y";\nexport * from "./z";\ninterface A {\n  a: 1;\n}\ntype B = string;\nexport type { A, B };\nexport const a = x;\n',
    );
    expect(countsOf("lateTypeDecl")).toEqual({});
  });

  test.each([
    ["const a = 1;"],
    ["export const a = 1;"],
    ["function f() {}"],
    ["export default function f() {}"],
    ["class C {}"],
    ["enum E { A }"],
    ["f();"],
  ])("런타임 문 뒤의 선언을 센다: %s", (stmt) => {
    put("apps/web/src/lib/a.ts", `${stmt}\ntype T = string;\n`);
    expect(countsOf("lateTypeDecl")).toEqual({
      "apps/web/src/lib/a.ts": { lateTypeDecl: 1 },
    });
  });

  test("함수 안 타입 선언은 최상위가 아니라 lateTypeDecl 로 세지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      "const a = 1;\nfunction f() {\n  type T = string;\n}\n",
    );
    expect(countsOf("lateTypeDecl")).toEqual({});
  });

  test("src, api, shared 의 ts, tsx 만 보고 테스트와 선언 파일은 건너뛴다", () => {
    const code = "const a = 1;\ntype T = string;\n";
    put("apps/web/src/c.tsx", code);
    put("apps/api/_lib/a.ts", code);
    put("packages/shared/x/a.ts", code);
    put("scripts/a.ts", code);
    put("apps/web/src/a.js", code);
    put("apps/web/src/a.test.ts", code);
    put("apps/web/src/a.spec.tsx", code);
    put("apps/web/src/__tests__/a.ts", code);
    put("apps/web/src/a.d.ts", code);
    expect(countsOf("lateTypeDecl")).toEqual({
      "apps/api/_lib/a.ts": { lateTypeDecl: 1 },
      "packages/shared/x/a.ts": { lateTypeDecl: 1 },
      "apps/web/src/c.tsx": { lateTypeDecl: 1 },
    });
  });
});

describe("check-type-placement sharedTypeOutsideTypesFile", () => {
  test("types.ts 가 아닌 파일의 export 타입을 다른 두 파일이 import 하면 센다", () => {
    put("apps/web/src/lib/a.ts", "export interface A {\n  a: 1;\n}\n");
    put(
      "apps/web/src/lib/b.ts",
      'import type { A } from "./a";\nexport const b: A = x;\n',
    );
    put(
      "apps/web/src/lib/c.ts",
      'import type { A } from "./a";\nexport const c: A = x;\n',
    );
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({
      "apps/web/src/lib/a.ts": { sharedTypeOutsideTypesFile: 1 },
    });
  });

  /** @param {string} spec */
  const importA = (spec) =>
    `import type { A } from "${spec}";\nexport const v: A = x;\n`;

  test("가져오는 파일이 하나뿐이거나 같은 파일이 두 번 가져오면 세지 않는다", () => {
    put("apps/web/src/lib/a.ts", "export interface A {\n  a: 1;\n}\n");
    put(
      "apps/web/src/lib/b.ts",
      `${importA("./a")}import type { A as A2 } from "./a";\n`,
    );
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({});
  });

  test("테스트 파일이 가져오는 것은 세지 않는다", () => {
    put("apps/web/src/lib/a.ts", "export interface A {\n  a: 1;\n}\n");
    put("apps/web/src/lib/b.ts", importA("./a"));
    put("apps/web/src/lib/c.test.ts", importA("./a"));
    put("apps/web/src/lib/d.spec.tsx", importA("./a"));
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({});
  });

  test.each([
    ["apps/web/src/lib/types.ts"],
    ["apps/web/src/lib/x/types.ts"],
    ["packages/shared/x/a.ts"],
    ["packages/core/db/database.types.ts"],
  ])(
    "types.ts, shared/, database.types.ts 에 있는 타입은 세지 않는다: %s",
    (file) => {
      put(file, "export interface A {\n  a: 1;\n}\n");
      const spec = file
        .replace(/^apps\/web\/src\//, "@/")
        .replace(/^packages\//, "@winning/")
        .replace(/\.ts$/, "");
      put("apps/web/src/lib/b.ts", importA(spec));
      put("apps/web/src/lib/c.ts", importA(spec));
      const got = counts();
      expect(got[file]?.sharedTypeOutsideTypesFile).toBeUndefined();
    },
  );

  test("@/ 별칭, .js 확장자, 폴더 index, tsx 를 푼다", () => {
    put("apps/web/src/lib/a.ts", "export interface A {\n  a: 1;\n}\n");
    put("apps/web/src/lib/b.ts", importA("@/lib/a"));
    put("apps/web/src/lib/c.ts", importA("./a.js"));
    put("apps/web/src/ui/index.tsx", "export type B = string;\n");
    put(
      "apps/web/src/p/d.ts",
      'import type { B } from "../ui";\nexport const d: B = x;\n',
    );
    put(
      "apps/web/src/p/e.ts",
      'import { type B } from "@/ui/index";\nexport const e: B = x;\n',
    );
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({
      "apps/web/src/lib/a.ts": { sharedTypeOutsideTypesFile: 1 },
      "apps/web/src/ui/index.tsx": { sharedTypeOutsideTypesFile: 1 },
    });
  });

  test.each([
    ["#shared/x/a.js", "packages/shared/x/a.ts"],
    ["@winning/shared/x/a.js", "packages/shared/x/a.ts"],
    ["#core/x/a.js", "packages/core/x/a.ts"],
    ["@winning/core/x/a.js", "packages/core/x/a.ts"],
    ["#api/_lib/x/a.js", "apps/api/_lib/x/a.ts"],
  ])("패키지 별칭 %s 를 %s 로 푼다", (spec, file) => {
    put(file, "export interface A {\n  a: 1;\n}\n");
    put("apps/web/src/lib/b.ts", importA(spec));
    expect(countsOf("singleUseExportedType")).toEqual(
      file.startsWith("packages/shared/")
        ? {}
        : { [file]: { singleUseExportedType: 1 } },
    );
  });

  test("@winning/shared/ 의 types.ts 도 도메인 밖이라 import 가 풀려도 세지 않는다", () => {
    put("packages/shared/x/types.ts", "export type A = string;\n");
    put("apps/web/src/lib/y/b.ts", importA("@winning/shared/x/types.js"));
    expect(countsOf("crossDomainTypesImport")).toEqual({});
  });

  test("@winning/core/ 로 가져온 다른 도메인 types.ts 를 센다", () => {
    put("packages/core/x/types.ts", "export type A = string;\n");
    put("apps/web/src/lib/y/b.ts", importA("@winning/core/x/types.js"));
    expect(countsOf("crossDomainTypesImport")).toEqual({
      "apps/web/src/lib/y/b.ts": { crossDomainTypesImport: 1 },
    });
  });

  test("@winning/api/ 별칭을 푼다", () => {
    put("apps/api/_lib/x/a.ts", "export interface A {\n  a: 1;\n}\n");
    put("apps/api/_lib/x/b.ts", importA("@winning/api/_lib/x/a.js"));
    put("apps/api/_lib/x/c.ts", importA("@winning/api/_lib/x/a.js"));
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({
      "apps/api/_lib/x/a.ts": { sharedTypeOutsideTypesFile: 1 },
    });
  });

  test("export { A } 로 따로 내보낸 타입과 별칭 import(as)도 센다", () => {
    put("apps/web/src/lib/a.ts", "interface A {\n  a: 1;\n}\nexport { A };\n");
    put(
      "apps/web/src/lib/b.ts",
      'import type { A as X } from "./a";\nexport const v: X = x;\n',
    );
    put("apps/web/src/lib/c.ts", importA("./a"));
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({
      "apps/web/src/lib/a.ts": { sharedTypeOutsideTypesFile: 1 },
    });
  });

  test("export 하지 않은 타입, 타입이 아닌 export, 다른 이름은 세지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      "interface Hidden {\n  a: 1;\n}\nexport const A = 1;\nexport type Other = string;\n",
    );
    put(
      "apps/web/src/lib/b.ts",
      'import { A, Hidden } from "./a";\nexport const v = A;\n',
    );
    put(
      "apps/web/src/lib/c.ts",
      'import { A, Hidden } from "./a";\nexport const w = A;\n',
    );
    expect(sharedFiles()).toEqual([]);
  });

  test("zod 계약 파일(z.output 으로 파생한 타입이 있는 파일)은 세지 않는다", () => {
    put(
      "apps/web/src/lib/contract.ts",
      "export const S = z.object({});\nexport type A = z.output<typeof S>;\nexport interface Extra {\n  a: 1;\n}\n",
    );
    put(
      "apps/web/src/lib/b.ts",
      'import type { A, Extra } from "./contract";\nexport const v = 1;\n',
    );
    put(
      "apps/web/src/lib/c.ts",
      'import type { A, Extra } from "./contract";\nexport const w = 1;\n',
    );
    expect(sharedFiles()).toEqual([]);
  });

  test("패키지 import 와 추적하지 않는 파일은 무시하고 죽지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      'import type { A } from "react";\nimport type { B } from "./missing";\nexport const v = 1;\n',
    );
    expect(countsOf("sharedTypeOutsideTypesFile")).toEqual({});
  });
});

describe("check-type-placement untypedApiParse", () => {
  test.each([
    ['api.get("x").json();', 1],
    ['const a = await api.get("x", { signal }).json();', 1],
    ['api.post("x", { json: b }).json<Foo>();', 1],
    ['ky.get("x").json();', 1],
    ['const a = (await api.get("x").json(schema)) as Foo;', 1],
    ['const a = (await api.get("x")) as Foo;', 1],
    ['const a = <Foo>await api.get("x");', 1],
    ["const a = (await res.json()) as Foo;", 1],
    ["const a = (await res.json().catch(() => null)) as Foo | null;", 1],
    ['const a = (await api.get("x").json()) as Foo;', 2],
  ])("스키마 없는 파싱을 센다: %s", (code, n) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(counts()).toEqual({
      "apps/web/src/lib/a.ts": { untypedApiParse: n },
    });
  });

  test.each([
    ['await api.get("x").json(schema);'],
    ['await api.get("x", { signal }).json(schema);'],
    ["await res.json();"],
    ["const a = await res.json().catch(() => null);"],
    ['await api.delete("x");'],
    ['const a = (await api.get("x").json(schema)) as const;'],
    ["const a = (await res.json()) as unknown;"],
    ["const a = value as Foo;"],
    ['other.get("x").json();'],
  ])("파싱이 스키마로 되었거나 API 호출이 아니면 세지 않는다: %s", (code) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(counts()).toEqual({});
  });

  test("src 밖 파일과 테스트는 세지 않는다", () => {
    const code = 'api.get("x").json();\n';
    put("apps/api/_lib/a.ts", code);
    put("packages/shared/x/a.ts", code);
    put("apps/web/src/lib/a.test.ts", code);
    expect(counts()).toEqual({});
  });
});

describe("check-type-placement localTypeDecl", () => {
  test.each([
    ["function f() {\n  interface A { a: 1 }\n}"],
    ["const f = () => {\n  type A = string;\n};"],
    ["class C {\n  m() {\n    type A = string;\n  }\n}"],
    ["if (x) {\n  interface A { a: 1 }\n}"],
    ["{\n  type A = string;\n}"],
    ["switch (x) {\n  case 1:\n    type A = string;\n}"],
  ])("함수, 메서드, 블록 안 타입 선언을 센다: %s", (code) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(counts()["apps/web/src/lib/a.ts"]?.localTypeDecl).toBe(1);
  });

  test("최상위와 declare global, namespace 안 선언은 세지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      "interface A { a: 1 }\ntype B = string;\ndeclare global {\n  interface Window { a: 1 }\n}\n",
    );
    expect(counts()["apps/web/src/lib/a.ts"]?.localTypeDecl).toBeUndefined();
  });

  test("api, shared 도 보고 테스트는 건너뛴다", () => {
    const code = "function f() {\n  type A = string;\n}\n";
    put("apps/api/_lib/a.ts", code);
    put("packages/shared/x/a.ts", code);
    put("apps/web/src/a.test.ts", code);
    const got = counts();
    expect(got["apps/api/_lib/a.ts"]).toEqual({ localTypeDecl: 1 });
    expect(got["packages/shared/x/a.ts"]).toEqual({ localTypeDecl: 1 });
    expect(got["apps/web/src/a.test.ts"]).toBeUndefined();
  });
});

describe("check-type-placement objectTypeAlias", () => {
  test.each([
    ["type A = { a: string };", 1],
    ["export type A = { a: string };", 1],
    ["type A = {};", 1],
    ["function f() {\n  type A = { a: string };\n}", 1],
    ["type A = { a: 1 };\ntype B = { b: 1 };", 2],
  ])("객체 리터럴 type 별칭을 센다: %s", (code, n) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(counts()["apps/web/src/lib/a.ts"]?.objectTypeAlias).toBe(n);
  });

  test.each([
    ["interface A { a: string }"],
    ['type A = "a" | "b";'],
    ["type A = { a: 1 } | { b: 1 };"],
    ["type A = { a: 1 } & B;"],
    ["type A = { [K in Keys]: string };"],
    ["type A<T> = T extends string ? 1 : 2;"],
    ["type A = z.infer<typeof s>;"],
    ["type A = z.output<typeof s>;"],
    ["type A = typeof value;"],
    ["type A = B;"],
  ])("객체 리터럴 별칭이 아니면 세지 않는다: %s", (code) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(counts()["apps/web/src/lib/a.ts"]?.objectTypeAlias).toBeUndefined();
  });

  test("src, api, shared 의 tsx 까지 보고 테스트와 다른 폴더는 건너뛴다", () => {
    const code = "type A = { a: 1 };\n";
    put("apps/web/src/c.tsx", code);
    put("apps/api/_lib/a.ts", code);
    put("packages/shared/x/a.ts", code);
    put("scripts/a.ts", code);
    put("apps/web/src/a.test.ts", code);
    const got = counts();
    expect(got["apps/web/src/c.tsx"]?.objectTypeAlias).toBe(1);
    expect(got["apps/api/_lib/a.ts"]?.objectTypeAlias).toBe(1);
    expect(got["packages/shared/x/a.ts"]?.objectTypeAlias).toBe(1);
    expect(got["scripts/a.ts"]).toBeUndefined();
    expect(got["apps/web/src/a.test.ts"]).toBeUndefined();
  });
});

describe("check-type-placement longInlineObjectType", () => {
  const four = "{ a: 1; b: 2; c: 3; d: 4 }";
  const three = "{ a: 1; b: 2; c: 3 }";

  test.each([
    [`function f(p: ${four}) {}`],
    [`const f = (p: ${four}) => 1;`],
    [`function f(): ${four} { return x; }`],
    [`const f = (): Promise<${four}> => x;`],
    [`const v: ${four} = x;`],
    [`const v = useState<${four}>(x);`],
    [`const v: Array<${four}> = x;`],
    [`class C {\n  m(p: ${four}) {}\n}`],
  ])("멤버가 4개 이상인 인라인 객체 타입을 센다: %s", (code) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(countsOf("longInlineObjectType")).toEqual({
      "apps/web/src/lib/a.ts": { longInlineObjectType: 1 },
    });
  });

  test.each([
    [`function f(p: ${three}) {}`],
    [`const v: ${three} = x;`],
    [`type A = ${four};`],
    [`interface A {\n  p: ${four};\n}`],
    [`interface A {\n  m(p: ${four}): void;\n}`],
    [`type A = Promise<${four}>;`],
    [`function f(p: Foo) {}`],
  ])("멤버가 3개 이하이거나 타입 선언 안이면 세지 않는다: %s", (code) => {
    put("apps/web/src/lib/a.ts", `${code}\n`);
    expect(countsOf("longInlineObjectType")).toEqual({});
  });

  test("파라미터 안 중첩 리터럴은 바깥 것만 센다", () => {
    put(
      "apps/web/src/lib/a.ts",
      `function f(p: { a: ${four}; b: 1; c: 2; d: 3 }, q: ${four}) {}\n`,
    );
    expect(countsOf("longInlineObjectType")).toEqual({
      "apps/web/src/lib/a.ts": { longInlineObjectType: 2 },
    });
  });
});

describe("check-type-placement runtimeInTypesFile", () => {
  test("types.ts 의 런타임 문을 문장마다 센다", () => {
    put(
      "apps/web/src/lib/x/types.ts",
      'import type { A } from "./a";\nexport interface B { a: A }\nexport const LIMIT = 3;\nexport function f() {}\nexport enum E { A }\n',
    );
    expect(countsOf("runtimeInTypesFile")).toEqual({
      "apps/web/src/lib/x/types.ts": { runtimeInTypesFile: 3 },
    });
  });

  test("타입만 있는 types.ts 와 이름이 다른 파일은 세지 않는다", () => {
    put(
      "apps/web/src/lib/x/types.ts",
      'import type { A } from "./a";\nexport type { A };\nexport * from "./b";\nexport interface B { a: A }\n',
    );
    put("apps/web/src/lib/x/formTypes.ts", "export const LIMIT = 3;\n");
    put("apps/web/src/lib/x/mytypes.ts", "export const LIMIT = 3;\n");
    put("packages/core/db/database.types.ts", "export const Json = 1;\n");
    expect(countsOf("runtimeInTypesFile")).toEqual({});
  });

  test("api, shared 의 types.ts 도 보고 테스트는 건너뛴다", () => {
    put("apps/api/_lib/x/types.ts", "export const A = 1;\n");
    put("packages/shared/x/types.ts", "export const A = 1;\n");
    put("apps/web/src/lib/types.test.ts", "export const A = 1;\n");
    expect(countsOf("runtimeInTypesFile")).toEqual({
      "apps/api/_lib/x/types.ts": { runtimeInTypesFile: 1 },
      "packages/shared/x/types.ts": { runtimeInTypesFile: 1 },
    });
  });
});

describe("check-type-placement crossDomainTypesImport", () => {
  const types = "export interface A {\n  a: 1;\n}\n";
  /** @param {string} spec */
  const imp = (spec) =>
    `import type { A } from "${spec}";\nexport const v: A = x;\n`;

  test("다른 도메인의 types.ts 에서 가져오면 import 선언마다 센다", () => {
    put("apps/web/src/lib/inquiry/types.ts", types);
    put("apps/web/src/lib/growth/a.ts", imp("../inquiry/types"));
    put("apps/web/src/pages/growth/b.tsx", imp("@/lib/inquiry/types"));
    put(
      "apps/web/src/components/growth/c.tsx",
      imp("../../lib/inquiry/types.ts"),
    );
    expect(countsOf("crossDomainTypesImport")).toEqual({
      "apps/web/src/components/growth/c.tsx": { crossDomainTypesImport: 1 },
      "apps/web/src/lib/growth/a.ts": { crossDomainTypesImport: 1 },
      "apps/web/src/pages/growth/b.tsx": { crossDomainTypesImport: 1 },
    });
  });

  test("같은 도메인, shared, types.ts 가 아닌 파일, 폴더 밖 파일은 세지 않는다", () => {
    put("apps/web/src/lib/inquiry/types.ts", types);
    put("apps/web/src/lib/inquiry/a.ts", imp("./types"));
    put("apps/web/src/pages/inquiry/b.tsx", imp("@/lib/inquiry/types"));
    put("packages/shared/inquiry/types.ts", types);
    put(
      "apps/web/src/lib/growth/c.ts",
      imp("@winning/shared/inquiry/types.js"),
    );
    put("apps/web/src/lib/inquiry/other.ts", types);
    put("apps/web/src/lib/growth/d.ts", imp("../inquiry/other"));
    put("apps/web/src/lib/types.ts", types);
    put("apps/web/src/lib/growth/e.ts", imp("../types"));
    put("apps/web/src/lib/f.ts", imp("./inquiry/types"));
    expect(countsOf("crossDomainTypesImport")).toEqual({});
  });

  test("apps/api/_lib 와 api/_routes 도 도메인으로 본다", () => {
    put("apps/api/_lib/inquiry/types.ts", types);
    put("apps/api/_routes/growth/a.ts", imp("../../_lib/inquiry/types.js"));
    put("apps/api/_lib/inquiry/b.ts", imp("./types.js"));
    expect(countsOf("crossDomainTypesImport")).toEqual({
      "apps/api/_routes/growth/a.ts": { crossDomainTypesImport: 1 },
    });
  });

  test("테스트 파일이 가져오는 것은 세지 않는다", () => {
    put("apps/web/src/lib/inquiry/types.ts", types);
    put("apps/web/src/lib/growth/a.test.ts", imp("../inquiry/types"));
    expect(countsOf("crossDomainTypesImport")).toEqual({});
  });
});

describe("check-type-placement singleUseExportedType", () => {
  const decl = "export interface A {\n  a: 1;\n}\n";
  /** @param {string} spec */
  const imp = (spec) =>
    `import type { A } from "${spec}";\nexport const v: A = x;\n`;

  test("export 한 타입을 다른 파일 정확히 하나만 가져오면 선언마다 센다", () => {
    put("apps/web/src/lib/a.ts", `${decl}export type B = string;\n`);
    put("apps/web/src/lib/b.ts", imp("./a"));
    expect(countsOf("singleUseExportedType")).toEqual({
      "apps/web/src/lib/a.ts": { singleUseExportedType: 1 },
    });
  });

  test("types.ts 에 있어도 하나만 가져오면 센다", () => {
    put("apps/web/src/lib/x/types.ts", decl);
    put("apps/web/src/lib/x/b.ts", imp("./types"));
    expect(countsOf("singleUseExportedType")).toEqual({
      "apps/web/src/lib/x/types.ts": { singleUseExportedType: 1 },
    });
  });

  test("같은 파일의 다른 타입이 쓰는 types.ts 타입은 하나만 가져와도 세지 않는다", () => {
    put(
      "apps/web/src/lib/x/types.ts",
      `${decl}export interface Holder {\n  items: A[];\n}\n`,
    );
    put("apps/web/src/lib/x/b.ts", imp("./types"));
    expect(countsOf("singleUseExportedType")).toEqual({});
  });

  test("자기 선언 안에서만 자기를 가리키면(재귀) 하나만 가져올 때 센다", () => {
    put(
      "apps/web/src/lib/x/types.ts",
      "export interface A {\n  a: 1;\n  children: A[];\n}\n",
    );
    put("apps/web/src/lib/x/b.ts", imp("./types"));
    expect(countsOf("singleUseExportedType")).toEqual({
      "apps/web/src/lib/x/types.ts": { singleUseExportedType: 1 },
    });
  });

  test("types.ts 가 아닌 파일도 같은 파일이 그 타입을 쓰면 세지 않는다", () => {
    put(
      "apps/web/src/lib/a.ts",
      `${decl}export function make(): A {\n  return { a: 1 };\n}\n`,
    );
    put("apps/web/src/lib/b.ts", imp("./a"));
    expect(countsOf("singleUseExportedType")).toEqual({});
  });

  test("가져오는 파일이 0개, 2개 이상이면 세지 않는다", () => {
    put("apps/web/src/lib/a.ts", decl);
    put("apps/web/src/lib/c.ts", decl);
    put("apps/web/src/lib/d1.ts", imp("./c"));
    put("apps/web/src/lib/d2.ts", imp("./c"));
    expect(countsOf("singleUseExportedType")).toEqual({});
  });

  test("packages/shared/, zod 계약 파일, database.types.ts 는 세지 않는다", () => {
    put("packages/shared/x/a.ts", decl);
    put("apps/web/src/lib/b.ts", imp("@winning/shared/x/a.js"));
    put(
      "apps/web/src/lib/contract.ts",
      "export const S = z.object({});\nexport type Z = z.output<typeof S>;\nexport interface A {\n  a: 1;\n}\n",
    );
    put("apps/web/src/lib/c.ts", imp("./contract"));
    put("packages/core/db/database.types.ts", decl);
    put("apps/web/src/lib/d.ts", imp("@/types/database.types"));
    expect(countsOf("singleUseExportedType")).toEqual({});
  });

  test("테스트 파일이 가져오는 것은 세지 않고, 테스트 하나와 소비자 하나면 소비자만 센다", () => {
    put("apps/web/src/lib/a.ts", decl);
    put("apps/web/src/lib/b.ts", imp("./a"));
    put("apps/web/src/lib/c.test.ts", imp("./a"));
    expect(countsOf("singleUseExportedType")).toEqual({
      "apps/web/src/lib/a.ts": { singleUseExportedType: 1 },
    });
  });
});

describe("check-type-placement targetFiles", () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..");

  test.each([
    ["apps/web/src/"],
    ["apps/api/"],
    ["api/"],
    ["packages/shared/"],
    ["packages/core/"],
  ])("이 저장소의 %s 파일을 검사한다", (dir) => {
    expect(targetFiles(repo).some((f) => f.startsWith(dir))).toBe(true);
  });
});
