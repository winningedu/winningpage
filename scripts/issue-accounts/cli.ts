// 명령 해석, 시작 조건, 프로젝트 확인. 비밀 값은 프로세스 환경에서만 읽고 .env 파일은 읽지 않는다.

import { parseArgs } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check } from "./check.js";
import { CliError } from "./errors.js";
import { type IssueIo, issue } from "./issue.js";
import { reissue } from "./reissue.js";
import { calendarDate } from "./roster.js";
import type { Print } from "./types.js";

interface Deps {
  env: Record<string, string | undefined>;
  print: Print;
  ask: (question: string) => Promise<string>;
  connect: (url: string, key: string) => SupabaseClient;
}

const USAGE = [
  "USAGE",
  "check --roster <xlsx> --tenant <기관> --year 27 [--start YYYY-MM-DD --end YYYY-MM-DD] [--second-parent] [--confirm 16=existing,9:parent=new]",
  "issue (check 의 인자) --operator <email> --out <폴더> [--yes-project <ref>]",
  "reissue <아이디> --operator <email> --out <폴더> [--yes-project <ref>]",
].join("\n");

const OPTIONS = {
  roster: { type: "string" },
  tenant: { type: "string" },
  year: { type: "string" },
  start: { type: "string" },
  end: { type: "string" },
  operator: { type: "string" },
  out: { type: "string" },
  confirm: { type: "string" },
  "second-parent": { type: "boolean" },
  "yes-project": { type: "string" },
} as const;

type TextOption = Exclude<keyof typeof OPTIONS, "second-parent">;
type Values = Partial<Record<TextOption, string>> & {
  "second-parent"?: boolean;
};

function need(values: Values, name: TextOption): string {
  const value = values[name];
  if (!value) throw new CliError(`ARG_MISSING --${name}`);
  return value;
}

function runInput(values: Values) {
  const roster = need(values, "roster");
  const tenant = need(values, "tenant");
  const year = need(values, "year");
  if (!/^\d{2}$/.test(year)) throw new CliError("BAD_ARG --year");
  const date = (name: "start" | "end") => {
    const result = calendarDate(values[name] ?? "");
    if (result === undefined) throw new CliError(`BAD_ARG --${name}`);
    return result ?? undefined;
  };
  return {
    roster,
    tenant,
    year,
    period: { start: date("start"), end: date("end") },
    secondParent: values["second-parent"] ?? false,
    confirm: values.confirm ?? "",
  };
}

function connectFrom({ env, connect }: Deps) {
  // 지정 알림톡(N-01)은 이 스크립트로 보내지 않는다.
  if (env.ALIGO_TPL_PREMIUM_DESIGNATED) {
    throw new CliError("ALIGO_TPL_PREMIUM_DESIGNATED_SET");
  }
  const required = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new CliError(`ENV_MISSING ${name}`);
    return value;
  };
  const url = required("SUPABASE_URL");
  const key = required("SUPABASE_SECRET_KEY");
  const { protocol, host, hostname } = new URL(url);
  // 로컬 스택은 프로젝트 ref 가 없다.
  const local =
    protocol === "http:" && ["127.0.0.1", "localhost"].includes(hostname);
  const ref = local ? "local" : hostname.split(".")[0];
  return { admin: connect(url, key), host, ref };
}

async function run(argv: string[], deps: Deps): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
  });
  const [command, loginId] = positionals;
  if (command !== "check" && command !== "issue" && command !== "reissue") {
    throw new CliError(USAGE);
  }
  const { admin, host, ref } = connectFrom(deps);
  const { print, ask } = deps;
  const io: IssueIo = {
    print,
    async confirmWrite(people) {
      print(`프로젝트 ${host}, 사람 ${people}명`);
      const answer =
        values["yes-project"] ?? (await ask("프로젝트 ref 를 입력해 주세요: "));
      if (answer.trim() !== ref) throw new CliError("PROJECT_REF_MISMATCH");
    },
  };

  if (command === "check") {
    return check(admin, runInput(values), print);
  }
  const operator = need(values, "operator");
  const out = need(values, "out");
  if (command === "issue") {
    return issue(admin, { ...runInput(values), operator, out }, io);
  }
  if (!loginId) throw new CliError("ARG_MISSING <아이디>");
  return reissue(admin, { loginId, operator, out }, io);
}

export async function runCli(argv: string[], deps: Deps): Promise<number> {
  try {
    return await run(argv, deps);
  } catch (error) {
    if (error instanceof CliError) deps.print(error.message);
    // 다른 오류의 문구에는 경로, 이름, 번호가 섞일 수 있어 코드만 찍는다.
    else {
      const { code } = error as { code?: string };
      deps.print(`ERROR ${code ?? "UNEXPECTED"}`);
    }
    return 1;
  }
}
