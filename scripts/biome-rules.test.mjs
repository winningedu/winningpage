import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const biome = join(repo, "node_modules/.bin/biome");

/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "biome-rules-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  copyFileSync(join(repo, "biome.json"), join(root, "biome.json"));
  mkdirSync(join(root, "apps/web/src"), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

// 저장소 biome.json 으로 픽스처 한 파일을 lint 해 종료 코드와 출력을 돌려준다.
/** @param {Record<string, string>} files */
function lint(files) {
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, "apps/web/src", name), text);
  }
  const r = spawnSync(
    biome,
    ["lint", "--diagnostic-level=error", "apps/web/src"],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("biome.json 타입 규칙", () => {
  test("enum 은 오류다", () => {
    const r = lint({ "a.ts": "export enum E {\n  A,\n}\n" });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("noEnum");
  });

  test("namespace 는 오류다", () => {
    const r = lint({
      "a.ts": "export namespace N {\n  export const a = 1;\n}\n",
    });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("noNamespace");
  });

  test("타입만 쓰는 import 에 type 이 없으면 오류다", () => {
    const r = lint({
      "t.ts": "export interface T {\n  a: 1;\n}\n",
      "a.ts": 'import { T } from "./t";\n\nexport const v: T = { a: 1 };\n',
    });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("useImportType");
  });

  test("깨끗한 파일은 통과한다", () => {
    const r = lint({
      "t.ts": "export interface T {\n  a: 1;\n}\n",
      "a.ts":
        'import type { T } from "./t";\n\nexport const v: T = { a: 1 };\n',
    });
    expect(r.code).toBe(0);
  });
});
