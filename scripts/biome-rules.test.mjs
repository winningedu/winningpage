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
    mkdirSync(dirname(join(root, "apps/web/src", name)), { recursive: true });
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

// 아래 두 규칙은 nursery 라 Biome 를 올리면 조용히 달라질 수 있다. 0건은 통과의
// 증거가 아니므로, 걸려야 하는 코드가 걸리는지를 함께 본다. 두 규칙은 일부
// 폴더에만 켜져 있어 픽스처를 그 폴더에 둔다.
const SCOPED = "components/goal/Probe.tsx";

/** @param {string} className */
const withClass = (className) =>
  `export function Probe() {\n  return <p className=${className}>a</p>;\n}\n`;

const REF_READ = `import { useRef } from "react";

export function Probe() {
  const ref = useRef(0);
  return <p>{ref.current}</p>;
}
`;

describe("biome.json 글자 크기 토큰 규칙", () => {
  test.each([
    ["기본", '"text-[12px]"'],
    ["variant", '"hover:text-[0.875rem]"'],
    ["important", '"!text-[13px]"'],
    ["cn 인자", '{cn("a", on && "text-[16px]")}'],
    ["cva", '{cva("text-[24px]")()}'],
  ])("%s 형태의 임의 글자 크기는 오류다", (_name, className) => {
    const r = lint({ [SCOPED]: withClass(className) });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("noTailwindRestrictedClasses");
  });

  test("토큰, 목록에 없는 크기, 비슷한 이름은 0건이다", () => {
    const r = lint({
      [SCOPED]: withClass(
        '"text-app-body text-[2rem] subtext-[12px] text-[#111]"',
      ),
    });
    expect(r.out).not.toContain("noTailwindRestrictedClasses");
    expect(r.code).toBe(0);
  });
});

describe("biome.json React Compiler 규칙", () => {
  test.each([
    ["render 중 ref 읽기", REF_READ],
    [
      "effect 의 동기 setState",
      `import { useEffect, useState } from "react";

export function Probe() {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(1);
  }, []);
  return <p>{n}</p>;
}
`,
    ],
    [
      "render 중 Date.now",
      "export function Probe() {\n  return <p>{Date.now()}</p>;\n}\n",
    ],
  ])("%s 는 오류다", (_name, source) => {
    const r = lint({ [SCOPED]: source });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("useReactCompiler");
  });

  test("정상 컴포넌트는 0건이다", () => {
    const r = lint({
      [SCOPED]: `import { useState } from "react";

export function Probe() {
  const [n, setN] = useState(0);
  return (
    <button type="button" onClick={() => setN(n + 1)}>
      {n}
    </button>
  );
}
`,
    });
    expect(r.out).not.toContain("useReactCompiler");
    expect(r.code).toBe(0);
  });

  // 알려진 누락이다. 이 시험이 실패하면 Biome 가 고친 것이므로 기대를 뒤집는다.
  test.each([
    ["declare", "declare const injected: string;\n"],
    ["namespace", "namespace N {\n  export const a = 1;\n}\n"],
  ])("파일에 %s 가 있으면 위반이 보고되지 않는다", (_name, line) => {
    const r = lint({ [SCOPED]: `${REF_READ}\n${line}` });
    expect(r.out).not.toContain("useReactCompiler");
  });
});
