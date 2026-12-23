import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "check-supabase-cli-pin.mjs",
);

/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "supabase-cli-pin-"));
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * @param {string} version package.json 의 supabase 버전
 * @param {string[]} steps 워크플로 steps 항목
 */
function check(version, steps, scripts = {}) {
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ devDependencies: { supabase: version }, scripts }),
  );
  writeFileSync(
    join(root, ".github", "workflows", "db.yml"),
    `jobs:\n  push:\n    steps:\n${steps.join("\n")}\n`,
  );
  const r = spawnSync("node", [script, root], { encoding: "utf8" });
  return { status: r.status, output: r.stdout + r.stderr };
}

const pinned = `      - uses: supabase/setup-cli@v3
        with:
          version: 2.122.0`;

describe("check-supabase-cli-pin", () => {
  test("모든 setup-cli step 의 version 이 package.json 과 같으면 통과한다", () => {
    const named = `      - name: CLI
        if: steps.changes.outputs.supabase == 'true'
        uses: supabase/setup-cli@v3
        with:
          version: "2.122.0"`;

    const result = check("2.122.0", [pinned, named]);

    expect(result.status).toBe(0);
  });

  test("version 이 package.json 과 다르면 실패한다", () => {
    const result = check("2.123.0", [pinned]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("db.yml:4");
    expect(result.output).toContain("2.122.0");
    expect(result.output).toContain("2.123.0");
  });

  test("version 이 없으면 다음 step 의 version 을 빌리지 않고 실패한다", () => {
    const missing = "      - uses: supabase/setup-cli@v3";
    const other = `      - uses: other/action@v1
        with:
          version: 2.122.0`;

    const result = check("2.122.0", [missing, other]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("db.yml:4");
    expect(result.output).toContain("version 없음");
  });

  test("원격 대상을 적지 않은 db push 는 실패한다", () => {
    const result = check("2.122.0", [
      pinned,
      "      - run: supabase db push --include-all --yes",
    ]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("db.yml:7");
    expect(result.output).toContain("--remote");
  });

  test("--yes 를 적지 않은 워크플로 db push 는 실패한다", () => {
    const result = check("2.122.0", [
      pinned,
      "      - run: supabase db push --include-all --remote",
    ]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("db.yml:7");
    expect(result.output).toContain("--yes");
  });

  test("여러 줄 run 의 db push 는 줄 이음을 합쳐서 본다", () => {
    const run = `      - run: |
          supabase db push \\
            --include-all --yes \\
            --remote`;

    const result = check("2.122.0", [pinned, run]);

    expect(result.status).toBe(0);
  });

  test("주석에 적은 db push 는 보지 않는다", () => {
    const result = check("2.122.0", [
      pinned,
      "      # supabase db push 는 CI 만 한다",
      "      - run: supabase db push --yes --remote",
    ]);

    expect(result.status).toBe(0);
  });

  test("package.json script 의 db push 도 원격 대상을 적어야 한다", () => {
    const result = check("2.122.0", [pinned], {
      "db:push": "supabase db push && echo --remote",
    });

    expect(result.status).toBe(1);
    expect(result.output).toContain("package.json");
    expect(result.output).toContain("db:push");
  });

  test("package.json 의 supabase 가 정확한 버전이 아니면 실패한다", () => {
    const result = check("^2.122.0", [pinned]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("^2.122.0");
  });
});
