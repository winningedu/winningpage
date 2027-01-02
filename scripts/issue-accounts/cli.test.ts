import { existsSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test, vi } from "vitest";
import { runCli } from "./cli.js";
import {
  fakeWorld,
  OPERATOR_EMAIL,
  student,
  workspace,
} from "./world.testkit.js";

const ENV = {
  SUPABASE_URL: "https://abcref.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

async function run(
  argv: string[],
  options: { env?: Record<string, string>; answer?: string } = {},
) {
  const world = fakeWorld();
  const lines: string[] = [];
  const connect = vi.fn((_url: string, _key: string) => world.client);
  const ask = vi.fn(async (_question: string) => options.answer ?? "");
  const code = await runCli(argv, {
    env: options.env ?? ENV,
    print: (line) => lines.push(line),
    ask,
    connect: connect as (url: string, key: string) => SupabaseClient,
  });
  return { code, lines, text: lines.join("\n"), world, connect, ask };
}

const roster = () => workspace([student(1)]);
const args = (space: ReturnType<typeof workspace>, command: string) => [
  command,
  "--roster",
  space.roster,
  "--tenant",
  "시험기관",
  "--year",
  "27",
  "--start",
  "2027-01-04",
  "--end",
  "2027-12-31",
];
const issueArgs = (space: ReturnType<typeof workspace>) => [
  ...args(space, "issue"),
  "--operator",
  OPERATOR_EMAIL,
  "--out",
  space.out,
];

describe("runCli", () => {
  test("check 는 환경의 주소와 열쇠로 읽기만 한다", async () => {
    const result = await run(args(roster(), "check"));

    expect(result.code).toBe(0);
    expect(result.connect).toHaveBeenCalledWith(
      ENV.SUPABASE_URL,
      ENV.SUPABASE_SECRET_KEY,
    );
    expect(result.text).toContain("판정: new 2");
    expect(result.ask).not.toHaveBeenCalled();
    expect(result.world.writes).toEqual([]);
  });

  test("--second-parent 를 주면 학부모2가 있는 줄은 학부모2를 쓴다고 알린다", async () => {
    const space = workspace([
      student(1, { 학부모2성함: "둘째부모", 학부모2전화: "010-0000-3001" }),
      student(2),
    ]);

    const plain = await run(args(space, "check"));
    const second = await run([...args(space, "check"), "--second-parent"]);

    expect(plain.lines).toContain(
      "학부모2가 있지만 첫 학부모를 쓰는 줄: 1건 (1)",
    );
    expect(second.lines).toContain("학부모2를 학부모로 쓰는 줄: 1건 (1)");
  });

  test("지정 알림톡 템플릿 코드가 있으면 시작하지 않는다", async () => {
    const result = await run(args(roster(), "check"), {
      env: { ...ENV, ALIGO_TPL_PREMIUM_DESIGNATED: "TX_1" },
    });

    expect(result.code).toBe(1);
    expect(result.lines).toEqual(["ALIGO_TPL_PREMIUM_DESIGNATED_SET"]);
    expect(result.connect).not.toHaveBeenCalled();
  });

  test("주소나 열쇠가 없으면 시작하지 않는다", async () => {
    const result = await run(args(roster(), "check"), {
      env: { SUPABASE_URL: ENV.SUPABASE_URL },
    });

    expect(result.code).toBe(1);
    expect(result.lines).toEqual(["ENV_MISSING SUPABASE_SECRET_KEY"]);
  });

  test("호스트와 사람 수를 보이고 입력한 ref 가 주소와 다르면 쓰지 않는다", async () => {
    const space = roster();

    const result = await run(issueArgs(space), { answer: "other" });

    expect(result.code).toBe(1);
    expect(result.lines).toContain("프로젝트 abcref.supabase.co, 사람 2명");
    expect(result.lines).toContain("PROJECT_REF_MISMATCH");
    expect(result.world.createUser).not.toHaveBeenCalled();
    expect(result.world.writes).toEqual([]);
  });

  test.each([
    ["입력", [], "abcref"],
    ["--yes-project", ["--yes-project", "abcref"], ""],
  ])("ref 가 %s 으로 맞으면 발급한다", async (_name, extra, answer) => {
    const space = roster();

    const result = await run([...issueArgs(space), ...extra], { answer });

    expect(result.code).toBe(0);
    expect(result.world.createUser).toHaveBeenCalledTimes(2);
    expect(existsSync(space.out)).toBe(true);
  });

  test.each(["http://127.0.0.1:54321", "http://localhost:54321"])(
    "로컬 스택 %s 의 ref 는 local 이다",
    async (url) => {
      const result = await run(
        [...issueArgs(roster()), "--yes-project", "local"],
        { env: { ...ENV, SUPABASE_URL: url } },
      );

      expect(result.code).toBe(0);
      expect(result.world.createUser).toHaveBeenCalledTimes(2);
    },
  );

  test("--yes-project 가 다르면 쓰지 않는다", async () => {
    const result = await run([...issueArgs(roster()), "--yes-project", "x"]);

    expect(result.code).toBe(1);
    expect(result.world.createUser).not.toHaveBeenCalled();
  });

  test("reissue 는 아이디를 받고 발급 계정이 아니면 1로 끝난다", async () => {
    const result = await run([
      "reissue",
      "wp27ZZZZ",
      "--operator",
      OPERATOR_EMAIL,
      "--out",
      roster().out,
    ]);

    expect(result.code).toBe(1);
    expect(result.lines).toEqual(["not_issued"]);
  });

  test.each([
    [[], "USAGE"],
    [["nope"], "USAGE"],
    [["check", "--tenant", "x", "--year", "27"], "ARG_MISSING --roster"],
    [
      ["check", "--roster", "a", "--tenant", "x", "--year", "2027"],
      "BAD_ARG --year",
    ],
    [
      [
        "check",
        "--roster",
        "a",
        "--tenant",
        "x",
        "--year",
        "27",
        "--start",
        "1/4",
      ],
      "BAD_ARG --start",
    ],
  ])("잘못된 인자 %j", async (argv, message) => {
    const result = await run(argv);

    expect(result.code).toBe(1);
    expect(result.lines[0]).toContain(message);
  });

  test("알 수 없는 오류는 코드만 찍는다", async () => {
    const result = await run([
      "check",
      "--roster",
      "/nonexistent/학생1.xlsx",
      "--tenant",
      "x",
      "--year",
      "27",
    ]);

    expect(result.code).toBe(1);
    expect(result.lines).toEqual(["ERROR ENOENT"]);
  });
});
