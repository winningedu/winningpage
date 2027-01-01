// 명단 엑셀로 프리미엄 계정을 발급하는 운영자 스크립트. 저장소 루트에서 tsx 로 돌린다.
//   SUPABASE_URL, SUPABASE_SECRET_KEY 를 환경에 넣고
//   pnpm exec tsx scripts/issue-accounts.ts check|issue|reissue ...
// process.exit 를 부르지 않는다. 지정 뒤에 예약된 작업이 끝나야 프로세스가 끝난다.

import { createInterface } from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";
import { runCli } from "./issue-accounts/cli.js";

// 서버 코드의 로그에는 프로필 id 나 오류 객체가 실려 화면에 내지 않고 건수만 센다.
let muted = 0;
for (const method of ["log", "info", "warn", "error", "debug"] as const) {
  console[method] = () => {
    muted += 1;
  };
}

const print = (line: string) => process.stdout.write(`${line}\n`);

process.exitCode = await runCli(process.argv.slice(2), {
  env: process.env,
  print,
  async ask(question) {
    const terminal = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    // 입력 없이 닫히면 빈 답이다.
    const closed = new Promise<string>((resolve) => {
      terminal.once("close", () => resolve(""));
    });
    try {
      return await Promise.race([terminal.question(question), closed]);
    } finally {
      terminal.close();
    }
  },
  connect: (url, key) =>
    createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
});

process.once("beforeExit", () => {
  if (muted > 0) print(`화면에 내지 않은 서버 로그 ${muted}건`);
});
