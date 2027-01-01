// 진짜 프로세스로 돌린다. 응답 뒤에 예약한 작업이 끝나기 전에 프로세스가 끝나지 않는지와
// 표준 출력, 표준 오류 전체에 개인정보가 없는지를 본다.

import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  fakeWorld,
  issueFiles,
  OPERATOR_EMAIL,
  student,
  workspace,
} from "./world.testkit.js";

const root = join(import.meta.dirname, "..", "..");
let server: Server | undefined;
afterEach(() => {
  server?.close();
});

async function body(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

/** PostgREST 와 Auth 요청을 가짜 DB 로 옮긴다. */
async function fakeServer(
  world: ReturnType<typeof fakeWorld>,
  onNotifications: () => Promise<void>,
) {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", "http://localhost");
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const reply = ({ data, error }: { data: unknown; error: unknown }) =>
      error ? send(400, error) : send(200, data);
    const admin = world.client;
    const [, , kind, name = "", rpcName = ""] = url.pathname.split("/");

    if (url.pathname.startsWith("/auth/")) {
      const { data } = await admin.auth.admin.createUser(await body(request));
      return send(200, data.user);
    }
    if (kind !== "v1") return send(404, {});
    if (name === "rpc") {
      return reply(await admin.rpc(rpcName, await body(request)));
    }
    if (request.method === "POST") {
      return reply(await admin.from(name).insert(await body(request)));
    }
    let query = admin.from(name).select("*");
    for (const [column, value] of url.searchParams) {
      const [operator, ...rest] = value.split(".");
      const operand = rest.join(".");
      if (column === "select") continue;
      if (column === "or") query = query.or(value.slice(1, -1));
      else if (operator === "eq") {
        // 주소의 값은 글자라 숫자 열은 되돌린다.
        const value = column === "school_year" ? Number(operand) : operand;
        query = query.eq(column, value);
      } else if (operator === "is") query = query.is(column, null);
      else if (operator === "in") {
        const list = operand.slice(1, -1).replaceAll('"', "").split(",");
        query = query.in(column, list);
      } else return send(400, { code: "FAKE" });
    }
    if (name === "premium_notifications") await onNotifications();
    return reply(await query);
  });
  await new Promise<void>((resolve) => server?.listen(0, resolve));
  const address = server.address() as { port: number };
  return `http://127.0.0.1:${address.port}`;
}

function runScript(args: string[], env: Record<string, string>, typed = "") {
  const child = spawn(
    join(root, "node_modules/.bin/tsx"),
    [join(root, "scripts/issue-accounts.ts"), ...args],
    { cwd: root, env: { PATH: process.env.PATH ?? "", ...env } },
  );
  child.stdin.end(typed);
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    child.on("close", (code) => resolve({ code, output }));
  });
}

const issueArgs = (space: ReturnType<typeof workspace>) => [
  "issue",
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
  "--operator",
  OPERATOR_EMAIL,
  "--out",
  space.out,
];

describe("scripts/issue-accounts.ts", () => {
  test("발급하고, 예약한 알림 작업이 끝난 뒤에 끝나고, 개인정보를 찍지 않는다", async () => {
    const world = fakeWorld();
    let answered = false;
    const url = await fakeServer(world, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      answered = true;
    });
    const space = workspace([student(1)]);

    const result = await runScript(
      [...issueArgs(space), "--yes-project", "local"],
      { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test" },
    );

    expect(result.output).toContain(
      "지정: 새로 1, 이미 지정 0, 학부모 채움 0, 지정 실패 0",
    );
    expect(answered).toBe(true);
    expect(result.code).toBe(0);
    const [file = []] = issueFiles(space.out);
    const secrets = [
      "학생1",
      "부모1",
      "010-0000",
      "0100000",
      "sb_secret",
      ...file.flatMap((l) => [l.아이디, l["임시 비밀번호"]]),
      ...world.rows("profiles").map((p) => p.id as string),
    ];
    for (const secret of secrets) {
      expect(result.output).not.toContain(secret);
    }
  }, 30_000);

  test.each([
    ["맞으면 발급한다", "local\n", 0],
    ["없이 입력이 끝나면 쓰지 않는다", "", 1],
  ])(
    "입력한 ref 가 %s",
    async (_name, typed, code) => {
      const world = fakeWorld();
      const url = await fakeServer(world, async () => {});
      const space = workspace([student(1)]);

      const result = await runScript(
        issueArgs(space),
        { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test" },
        typed,
      );

      expect(result.code).toBe(code);
      expect(world.createUser).toHaveBeenCalledTimes(code === 0 ? 2 : 0);
    },
    30_000,
  );
});
