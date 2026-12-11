// Vercel 의 Node 빌더는 타입 검사 host 에 realpath 가 없어 pnpm symlink 를 따라가지 못한다.
// supabase-js 의 타입이 import 하는 하위 패키지는 루트 node_modules 에서 찾아야 하므로
// package.json 에 직접 선언한다. supabase-js 를 올릴 때 함께 올리지 않으면 여기서 실패한다.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
/** @param {string} path */
const readJson = (path) => JSON.parse(readFileSync(join(repo, path), "utf8"));

const declared = readJson("package.json").dependencies;
const installed = readJson("node_modules/@supabase/supabase-js/package.json");

describe("supabase 타입 의존성", () => {
  test("supabase-js 는 정확한 버전으로 고정한다", () => {
    expect(declared["@supabase/supabase-js"]).toBe(installed.version);
  });

  test("supabase-js 의 하위 패키지를 같은 버전으로 직접 선언한다", () => {
    const required = installed.dependencies;
    const actual = Object.fromEntries(
      Object.keys(required).map((name) => [name, declared[name]]),
    );

    expect(actual).toEqual(required);
  });
});
