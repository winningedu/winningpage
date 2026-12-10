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

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "check-strict.mjs",
);

const TSCONFIG = {
  compilerOptions: {
    noEmit: true,
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    skipLibCheck: true,
  },
  include: ["src"],
};

/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "strict-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  put("tsconfig.json", `${JSON.stringify(TSCONFIG)}\n`);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * @param {string} path
 * @param {string} content
 */
function put(path, content) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** @param {...string} args */
function run(...args) {
  const r = spawnSync("node", [script, "--root", root, ...args], {
    encoding: "utf8",
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** @param {Record<string, Record<string, number>>} obj */
function setBaseline(obj) {
  put("scripts/strict.baseline.json", `${JSON.stringify(obj, null, 2)}\n`);
}

const implicitAny = "export function f(a) {\n  return a;\n}\n";

describe("check-strict", () => {
  test("baseline 에 없는 파일의 strict 오류는 실패하고 파일과 코드를 보여준다", () => {
    put("src/a.ts", implicitAny);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("src/a.ts");
    expect(r.out).toContain("TS7006");
  });

  test("verbatimModuleSyntax 와 erasableSyntaxOnly 위반도 센다", () => {
    put("src/t.ts", "export interface T {\n  a: 1;\n}\n");
    put(
      "src/a.ts",
      'import { T } from "./t";\nexport const v: T = { a: 1 };\n',
    );
    put("src/b.ts", "export enum E {\n  A,\n}\n");
    const r = run("--update");
    expect(r.code).toBe(0);
    const base = JSON.parse(
      readFileSync(join(root, "scripts/strict.baseline.json"), "utf8"),
    );
    expect(base["tsconfig.json"]["src/a.ts"]).toBe(1);
    expect(base["tsconfig.json"]["src/b.ts"]).toBe(1);
    expect(run().out).toMatch(/TS1294:\s+1\b/);
    expect(run().out).toMatch(/TS1484:\s+1\b/);
  });

  test("baseline 이하면 통과하고 초과하면 실패하며, 줄면 갱신 힌트를 낸다", () => {
    put("src/a.ts", `${implicitAny}export function g(b) {\n  return b;\n}\n`);
    setBaseline({ "tsconfig.json": { "src/a.ts": 2 } });
    const equal = run();
    expect(equal.code).toBe(0);
    expect(equal.out).not.toContain("--update");

    setBaseline({ "tsconfig.json": { "src/a.ts": 1 } });
    const over = run();
    expect(over.code).toBe(1);
    expect(over.out).toContain("src/a.ts: 2 (baseline 1)");

    setBaseline({ "tsconfig.json": { "src/a.ts": 3 } });
    const under = run();
    expect(under.code).toBe(0);
    expect(under.out).toContain("--update");
  });

  test("파일이 사라진 baseline 항목은 줄어든 것으로 본다", () => {
    put("src/a.ts", "export const a = 1;\n");
    setBaseline({ "tsconfig.json": { "src/gone.ts": 1 } });
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("--update");
  });

  test("--update 는 오류가 있는 파일만 정렬해서 쓰고 다시 돌려도 같다", () => {
    put("src/b.ts", implicitAny);
    put("src/a.ts", `${implicitAny}export function g(b) {\n  return b;\n}\n`);
    put("src/clean.ts", "export const c = 1;\n");
    expect(run("--update").code).toBe(0);
    const path = join(root, "scripts/strict.baseline.json");
    const first = readFileSync(path, "utf8");
    expect(first).toBe(
      `${JSON.stringify({ "tsconfig.json": { "src/a.ts": 2, "src/b.ts": 1 } }, null, 2)}\n`,
    );
    expect(run("--update").code).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(first);
    expect(run().code).toBe(0);
  });

  test("통과해도 오류 코드별 합계를 항상 출력한다", () => {
    put("src/a.ts", implicitAny);
    setBaseline({ "tsconfig.json": { "src/a.ts": 1 } });
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/TS7006:\s+1\b/);
  });

  test("api/tsconfig.json 이 있으면 별도 프로젝트로 센다", () => {
    put(
      "api/tsconfig.json",
      `${JSON.stringify({ extends: "../tsconfig.json", include: ["**/*"] })}\n`,
    );
    put("api/x.ts", implicitAny);
    expect(run("--update").code).toBe(0);
    const base = JSON.parse(
      readFileSync(join(root, "scripts/strict.baseline.json"), "utf8"),
    );
    expect(base["api/tsconfig.json"]["api/x.ts"]).toBe(1);
  });
});
