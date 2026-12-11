// 모든 supabase/setup-cli step 의 version 이 package.json 의 supabase 버전과 같은지 검사한다.
//
// setup-cli v3 는 pnpm 12 의 pnpm-lock.yaml(YAML 문서 2개)에서 버전을 읽지 못하고
// latest 를 설치한다. 그래서 워크플로에 version 을 적고, package.json 과 어긋나지 않게
// 이 스크립트로 막는다.
//
// 사용:
//   node scripts/check-supabase-cli-pin.mjs [저장소 루트]

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root =
  process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const workflowsDir = join(root, ".github", "workflows");

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const expected = String(pkg.devDependencies?.supabase);
if (!/^\d+\.\d+\.\d+$/.test(expected)) {
  console.error(
    `package.json devDependencies.supabase 는 정확한 버전이어야 한다: ${expected}`,
  );
  process.exit(1);
}

/** @param {string} line */
const indentOf = (line) => line.length - line.trimStart().length;

/**
 * uses 줄이 속한 step 의 줄들을 돌려준다.
 * @param {string[]} lines
 * @param {number} at
 */
function stepLines(lines, at) {
  let start = at;
  while (start > 0 && !lines[start]?.trimStart().startsWith("- ")) start--;
  const indent = indentOf(lines[start] ?? "");
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(
    (line) => line.trim() !== "" && indentOf(line) <= indent,
  );
  return lines.slice(start, end < 0 ? lines.length : start + 1 + end);
}

const errors = [];
let count = 0;

for (const file of readdirSync(workflowsDir).filter((f) =>
  /\.ya?ml$/.test(f),
)) {
  const lines = readFileSync(join(workflowsDir, file), "utf8").split("\n");
  for (const [at, line] of lines.entries()) {
    if (!/^\s*(- )?uses:\s*supabase\/setup-cli@/.test(line)) continue;
    count++;
    const version = stepLines(lines, at)
      .join("\n")
      .match(/^\s*version:\s*["']?([^"'\s#]+)/m)?.[1];
    if (version !== expected) {
      errors.push(
        `.github/workflows/${file}:${at + 1} supabase/setup-cli 의 version ${version ?? "없음"}, package.json 은 ${expected}`,
      );
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  console.error(
    `version 없음 또는 불일치: with.version 을 "${expected}" 로 맞춘다.`,
  );
  process.exit(1);
}

console.log(`setup-cli step ${count}개 모두 ${expected}`);
