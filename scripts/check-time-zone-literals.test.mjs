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
import { targetFiles } from "./check-time-zone-literals.mjs";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "check-time-zone-literals.mjs",
);

/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tz-literals-"));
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

/** @param {...string} args */
function run(...args) {
  const r = spawnSync("node", [script, "--root", root, ...args], {
    encoding: "utf8",
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** @param {Record<string, number>} obj */
function setBaseline(obj) {
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(
    join(root, "scripts/time-zone-literals.baseline.json"),
    `${JSON.stringify(obj, null, 2)}\n`,
  );
}

describe("check-time-zone-literals", () => {
  test("baseline에 없는 파일의 Asia/Seoul은 실패한다", () => {
    put("apps/api/a.ts", 'const tz = "Asia/Seoul";\n');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("apps/api/a.ts");
    expect(r.out).toContain(":1:");
  });

  test("tz-literal-ok 표식과 사유가 있으면 통과하고, 사유가 없으면 실패한다", () => {
    put(
      "apps/api/a.ts",
      'const tz = "Asia/Seoul"; // tz-literal-ok: 기존 행 기본 시간대 (D1)\n',
    );
    expect(run().code).toBe(0);
    put("apps/api/b.ts", 'const tz = "Asia/Seoul"; // tz-literal-ok:\n');
    put("apps/api/c.ts", 'const tz = "Asia/Seoul"; // tz-literal-ok\n');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("apps/api/b.ts");
    expect(r.out).toContain("apps/api/c.ts");
    expect(r.out).not.toContain("apps/api/a.ts");
  });

  test("baseline 이하면 통과하고 초과하면 실패하며, 줄어들면 갱신 힌트를 낸다", () => {
    put("apps/api/a.ts", 'a("Asia/Seoul");\nb("Asia/Seoul");\n');
    setBaseline({ "apps/api/a.ts": 2 });
    expect(run().code).toBe(0);

    setBaseline({ "apps/api/a.ts": 1 });
    const over = run();
    expect(over.code).toBe(1);
    expect(over.out).toContain("apps/api/a.ts: 2 (baseline 1)");

    setBaseline({ "apps/api/a.ts": 3 });
    const under = run();
    expect(under.code).toBe(0);
    expect(under.out).toContain("--update");
  });

  test.each([
    ['const o = "+09:00";'],
    ['const o = "+0900";'],
    ["const ms = 9 * 60 * 60 * 1000;"],
    ["const ms = 9*60*60;"],
    ["const s = 9 * 3600;"],
    ["const o = KST_OFFSET;"],
    ["const d = new Date().toISOString().slice(0, 10);"],
    ['const d = new Date().toISOString().split("T")[0];'],
    ["select now() at time zone 'Asia/Seoul';"],
  ])("고정 시간대 패턴을 잡는다: %s", (line) => {
    put("apps/web/src/pages/a.ts", `${line}\n`);
    expect(run().code).toBe(1);
  });

  test("로컬 Date getter는 api/와 src/lib/에서만 실패하고 UTC getter는 어디서나 통과한다", () => {
    put("apps/web/src/pages/a.ts", "const h = d.getHours();\n");
    put("apps/web/src/components/a.tsx", "d.setDate(1);\n");
    put("apps/api/utc.ts", "const h = d.getUTCHours();\n");
    put("apps/web/src/lib/utc.ts", "const h = d.getUTCDay();\n");
    expect(run().code).toBe(0);

    put("apps/web/src/lib/a.ts", "const h = d.getHours();\n");
    put("apps/api/b.ts", "d.setMonth(2);\n");
    put("api/c.ts", "d.setMonth(2);\n");
    put("packages/core/a.ts", "d.setMonth(2);\n");
    const r = run();
    expect(r.out).toContain("api/c.ts: 1");
    expect(r.out).toContain("packages/core/a.ts");
    expect(r.code).toBe(1);
    expect(r.out).toContain("apps/web/src/lib/a.ts");
    expect(r.out).toContain("apps/api/b.ts");
    expect(r.out).not.toContain("apps/web/src/pages/a.ts");
  });

  test("시간 모듈, 테스트 파일, 검사 스크립트 자신은 건너뛴다", () => {
    const line = 'const tz = "Asia/Seoul";\n';
    put("packages/core/time/zone.ts", line);
    put("apps/web/src/lib/a.test.ts", line);
    put("apps/web/src/a.test.tsx", line);
    put("apps/api/a.spec.ts", line);
    put("supabase/migrations/a.spec.sql", line);
    put("e2e/a.ts", line);
    put("scripts/check-time-zone-literals.mjs", line);
    put("scripts/check-time-zone-literals.test.mjs", line);
    put("docs/a.ts", line);
    put("apps/api/a.json", line);
    expect(run().code).toBe(0);
  });

  test("--update 출력은 정렬되어 결정적이다", () => {
    put("apps/web/src/b.ts", 'x("Asia/Seoul");\n');
    put("apps/api/a.ts", 'x("Asia/Seoul");\ny("+09:00");\n');
    expect(run("--update").code).toBe(0);
    const first = readFileSync(
      join(root, "scripts/time-zone-literals.baseline.json"),
      "utf8",
    );
    expect(first).toBe(
      `${JSON.stringify({ "apps/api/a.ts": 2, "apps/web/src/b.ts": 1 }, null, 2)}\n`,
    );
    expect(run("--update").code).toBe(0);
    expect(
      readFileSync(
        join(root, "scripts/time-zone-literals.baseline.json"),
        "utf8",
      ),
    ).toBe(first);
    expect(run().code).toBe(0);
  });

  test("적용이 끝난 마이그레이션(기준 시각 이하)은 세지 않고 이후 것은 센다", () => {
    const line = "select now() at time zone 'Asia/Seoul';\n";
    put("supabase/migrations/20261001000000_x.sql", line);
    expect(run().code).toBe(0);

    put("supabase/migrations/20261124000000_x.sql", line);
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("20261124000000_x.sql");
    expect(r.out).not.toContain("20261001000000_x.sql");
  });

  test("기준 시각과 같은 마이그레이션도 건너뛴다", () => {
    put(
      "supabase/migrations/20261123153447_x.sql",
      "select now() at time zone 'Asia/Seoul';\n",
    );
    expect(run().code).toBe(0);
  });
});

describe("check-time-zone-literals targetFiles", () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..");

  test.each([
    ["apps/web/src/"],
    ["apps/api/"],
    ["api/"],
    ["packages/core/"],
    ["scripts/"],
    ["supabase/migrations/"],
  ])("이 저장소의 %s 파일을 검사한다", (dir) => {
    expect(targetFiles(repo).some((f) => f.startsWith(dir))).toBe(true);
  });
});
