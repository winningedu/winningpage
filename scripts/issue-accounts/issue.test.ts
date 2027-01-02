import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyTempPassword } from "@winning/api/_lib/console/teacherAccounts.js";
import { ymdIn } from "@winning/core/time/day.js";
import { describe, expect, test } from "vitest";
import { issue } from "./issue.js";
import type { Cells } from "./roster.testkit.js";
import {
  fakeWorld,
  issueFiles,
  OPERATOR_EMAIL,
  student,
  watchStartRow,
  workspace,
} from "./world.testkit.js";

type World = ReturnType<typeof fakeWorld>;

async function run(
  space: ReturnType<typeof workspace>,
  world: World,
  extra: { confirm?: string; operator?: string; refuse?: boolean } = {},
) {
  const lines: string[] = [];
  let asked: number | undefined;
  const code = await issue(
    world.client,
    {
      roster: space.roster,
      tenant: "시험기관",
      year: "27",
      period: { start: "2027-01-04", end: "2027-12-31" },
      secondParent: false,
      operator: extra.operator ?? OPERATOR_EMAIL,
      out: space.out,
      confirm: extra.confirm ?? "",
    },
    {
      print: (line) => lines.push(line),
      confirmWrite: async (people) => {
        asked = people;
        if (extra.refuse) throw new Error("refused");
      },
    },
  );
  return { code, lines, text: lines.join("\n"), asked };
}

const untouched = (world: World, out: string) => {
  expect(world.createUser).not.toHaveBeenCalled();
  expect(world.rpc).not.toHaveBeenCalled();
  expect(world.writes).toEqual([]);
  expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
};

const siblings: Cells[] = [
  student(1),
  student(2, { 학부모성함: "부모1", 학부모전화: "010-0000-2001" }),
];

describe("issue: 쓰기 전에 멈춘다", () => {
  const member = {
    id: "20000000-0000-4000-8000-000000000001",
    name: "학생1",
    member_type: "student",
    phone: "010-0000-1001",
  };

  test.each([
    ["확인하지 않은 이미 회원", {}, "CONFIRM_REQUIRED 학생 1건 (1)"],
    ["빈 필수 값", { 학년: "" }, "학년 MISSING 1건 (1)"],
    ["없는 그룹", { 그룹: "없는반" }, "명단의 그룹이 없는 줄: 1건 (1)"],
  ] as const)("%s", async (_name, cells, message) => {
    const world = fakeWorld();
    if (Object.keys(cells).length === 0) world.rows("profiles").push(member);
    const space = workspace([student(1, cells), student(2)]);

    const result = await run(space, world);

    expect(result.code).toBe(1);
    expect(result.lines).toContain(message);
    expect(result.lines.at(-1)).toBe("멈춤: 아무것도 쓰지 않았습니다");
    expect(result.asked).toBeUndefined();
    untouched(world, space.out);
  });

  test("기관 종류가 프리미엄이 아니면 멈춘다", async () => {
    const world = fakeWorld();
    Object.assign(world.rows("tenants")[0] as object, { product_kind: "일반" });
    const space = workspace([student(1)]);

    const result = await run(space, world);

    expect(result.code).toBe(1);
    expect(result.lines).toContain(
      "기관 종류가 프리미엄이 아니라 issue 는 멈춥니다",
    );
    untouched(world, space.out);
  });

  test.each([
    "someone@example.com",
    "someone@uwellnow.com.example.com",
    "uwellnow.com",
  ])("작업자가 %s 이면 거절하고 이메일은 말하지 않는다", async (operator) => {
    const world = fakeWorld();
    world.rows("profiles").push({ id: "op-1", email: operator });
    const space = workspace([student(1)]);

    await expect(run(space, world, { operator })).rejects.toThrow(
      /^OPERATOR_NOT_UWELLNOW$/,
    );
    untouched(world, space.out);
  });

  test("시작 기록을 넣지 못하면 코드로 멈추고 파일도 계정도 만들지 않는다", async () => {
    const world = fakeWorld();
    world.errors["admin_access_logs.insert"] = {
      code: "23514",
      message: OPERATOR_EMAIL,
    };
    const space = workspace([student(1)]);

    await expect(run(space, world)).rejects.toThrow(/^DB_ERROR 23514$/);
    untouched(world, space.out);
  });

  test("프로젝트 확인을 거절하면 아무것도 쓰지 않는다", async () => {
    const world = fakeWorld();
    const space = workspace([student(1)]);

    await expect(run(space, world, { refuse: true })).rejects.toThrow(
      "refused",
    );
    untouched(world, space.out);
  });
});

describe("issue: 발급", () => {
  test("파일을 쓰기 전에 누가 어떤 파일로 실행하는지 남기고, 쓰기의 행위자는 비운다", async () => {
    const world = fakeWorld();
    const space = workspace(siblings);
    const startRow = watchStartRow(world, space.out);

    const result = await run(space, world);

    expect(startRow.files).toEqual([]);
    expect(world.writes[0]).toBe("admin_access_logs.insert");
    const [name] = readdirSync(space.out);
    expect(world.rows("admin_access_logs")).toEqual([
      {
        actor_kind: "hq",
        actor_login_id: "uwellnow",
        resource_key: "issuedAccounts",
        action: "account_issue",
        row_count: 3,
        reason: "명단으로 계정 발급, 3명",
        meta: { operator: OPERATOR_EMAIL, run: name },
      },
    ]);
    expect(world.rpc.mock.calls.length).toBeGreaterThan(0);
    for (const [, args] of world.rpc.mock.calls) {
      expect(args).toMatchObject({ p_actor: null, p_ip: null });
    }
    expect(result.text).not.toContain(OPERATOR_EMAIL);
    expect(result.text).not.toContain("uwellnow");
  });

  test("첫 발급 전에 파일을 쓰고, 발급하고 연결하고 지정한 뒤 결과를 적는다", async () => {
    const world = fakeWorld();
    const space = workspace(siblings);
    const create = world.createUser.getMockImplementation();
    let before: Record<string, string>[] | undefined;
    world.createUser.mockImplementation(async (input) => {
      before ??= issueFiles(space.out)[0];
      return (create as NonNullable<typeof create>)(input);
    });

    const result = await run(space, world);

    expect(result.code).toBe(0);
    expect(result.lines.at(-1)).toBe("문제 없이 끝났습니다");
    expect(result.asked).toBe(3);
    const [file = []] = issueFiles(space.out);
    expect(before).toEqual(file);
    expect(file.map((l) => [l.No, l.구분, l.이름, l.안내])).toEqual([
      ["1", "학생", "학생1", "새 계정"],
      ["1", "학부모", "부모1", "새 계정"],
      ["2", "학생", "학생2", "새 계정"],
    ]);
    for (const line of file) {
      const account = world
        .rows("profiles")
        .find((p) => p.username === line.아이디);
      const secret = world
        .rows("issued_accounts")
        .find((a) => a.profile_id === account?.id);
      expect(
        await verifyTempPassword(
          line["임시 비밀번호"] as string,
          secret?.temp_password_hash as string,
        ),
      ).toBe(true);
      expect(line.만료일).toBe(
        ymdIn(secret?.temp_expires_at as string, "Pacific/Kiritimati"),
      );
    }
    expect(world.rows("parent_child_links")).toHaveLength(2);
    expect(world.rows("premium_designations")).toHaveLength(2);
    expect(result.lines).toContain(
      "결과: 발급 3, 이미 발급 0, 쓰던 계정 0, 발급 실패 0",
    );
    expect(result.lines).toContain(
      "지정: 새로 2, 이미 지정 0, 학부모 채움 0, 지정 실패 0",
    );
  });

  test("다시 돌리면 새로 만들지 않고 앞 파일도 그대로다", async () => {
    const world = fakeWorld();
    const space = workspace(siblings);
    await run(space, world);
    const [name = ""] = readdirSync(space.out);
    const first = readFileSync(join(space.out, name));
    const ids = issueFiles(space.out)[0]?.map((l) => l.아이디);
    world.createUser.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 2));

    const result = await run(space, world);

    expect(result.code).toBe(0);
    expect(world.createUser).not.toHaveBeenCalled();
    expect(world.rows("parent_child_links")).toHaveLength(2);
    expect(world.rows("premium_designations")).toHaveLength(2);
    expect(readFileSync(join(space.out, name))).toEqual(first);
    const second = issueFiles(space.out)[1] ?? [];
    expect(second.map((l) => l.아이디)).toEqual(ids);
    for (const line of second) {
      expect(line.안내).toBe("앞 파일의 임시 비밀번호");
      expect(line["임시 비밀번호"]).toBe("");
    }
    expect(result.lines).toContain(
      "지정: 새로 0, 이미 지정 2, 학부모 채움 0, 지정 실패 0",
    );
  });

  test("실패한 줄은 까닭을 적고 나머지를 계속한다. 다시 돌리면 남은 것만 한다", async () => {
    const world = fakeWorld();
    const space = workspace([student(1), student(2)]);
    const create = world.createUser.getMockImplementation();
    world.createUser.mockImplementationOnce(async () => ({
      data: { user: null },
      error: { code: "unexpected_failure" },
    }));

    const result = await run(space, world);

    expect(result.code).toBe(1);
    expect(result.lines.at(-1)).toBe(
      "끝났지만 실패가 있습니다. 위 줄을 고친 뒤 같은 명령을 다시 돌려 주세요",
    );
    expect(result.lines).toContain("1 학생 failed AUTH_FAILED");
    expect(result.lines).toContain("1 학생 not_designated NOT_ISSUED");
    const [file = []] = issueFiles(space.out);
    expect(file[0]).toMatchObject({
      아이디: "",
      "임시 비밀번호": "",
      안내: "로그인 계정을 만들지 못했습니다",
    });
    expect(file.slice(1).map((l) => l.안내)).toEqual([
      "새 계정",
      "새 계정",
      "새 계정",
    ]);

    world.createUser.mockImplementation(create as NonNullable<typeof create>);
    world.createUser.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 2));
    const again = await run(space, world);

    expect(again.code).toBe(0);
    expect(world.createUser).toHaveBeenCalledTimes(1);
    expect(world.rows("premium_designations")).toHaveLength(2);
  });

  test("확인한 회원은 쓰던 계정으로 안내하고, 지정 실패는 안내에 남긴다", async () => {
    const world = fakeWorld();
    const id = "20000000-0000-4000-8000-000000000001";
    world.rows("profiles").push({
      id,
      name: "학생1",
      member_type: "student",
      phone: "010-0000-1001",
    });
    const rpc = world.rpc.getMockImplementation() as NonNullable<
      ReturnType<World["rpc"]["getMockImplementation"]>
    >;
    world.rpc.mockImplementation(async (name, args) =>
      name === "fn_premium_designate"
        ? { data: null, error: { code: "WC094", message: "학생1" } }
        : rpc(name, args),
    );
    const space = workspace([student(1)]);

    const result = await run(space, world, { confirm: "1=existing" });

    expect(result.code).toBe(1);
    expect(world.createUser).toHaveBeenCalledTimes(1);
    const [file = []] = issueFiles(space.out);
    expect(file[0]?.안내).toMatch(
      /^쓰던 계정으로 로그인. 프리미엄 지정을 하지 못했습니다/,
    );
    expect(file[0]).toMatchObject({ 아이디: "", "임시 비밀번호": "" });
    expect(
      result.lines.some((l) => l.startsWith("1 학생 not_designated ")),
    ).toBe(true);
  });
});

test("번호가 하나도 없는 기존 회원은 명단 번호로 지정하고 회원 정보는 그대로다", async () => {
  const world = fakeWorld();
  const id = "20000000-0000-4000-8000-000000000001";
  world
    .rows("profiles")
    .push({ id, name: "학생1", member_type: "student", phone: null });

  const result = await run(workspace([student(1)]), world, {
    confirm: "1=existing",
  });

  expect(result.code).toBe(0);
  expect(
    world.rpc.mock.calls.find((c) => c[0] === "fn_premium_designate")?.[1],
  ).toMatchObject({ p_student: id, p_phone: "01000001001" });
  expect(world.rows("profiles").find((p) => p.id === id)?.phone).toBeNull();
});

test("전체 실행에서 이름, 번호, 아이디, 비밀번호, 해시, 프로필 id 를 찍지 않는다", async () => {
  const world = fakeWorld();
  const space = workspace([
    ...siblings,
    student(3, { 학부모2성함: "둘째부모", 학부모2전화: "010-0000-3003" }),
  ]);
  world.createUser.mockImplementationOnce(async () => ({
    data: { user: null },
    error: { code: "x", message: "학생1 010-0000-1001" },
  }));

  const first = await run(space, world);
  await new Promise((resolve) => setTimeout(resolve, 2));
  const second = await run(space, world);

  const printed = `${first.text}\n${second.text}`;
  const secrets = [
    ...["학생1", "학생2", "학생3", "부모1", "부모3", "둘째부모"],
    ...["010-0000", "0100000", "나멘토", "알파"],
    ...issueFiles(space.out).flatMap((file) =>
      file.flatMap((l) => [l.아이디, l["임시 비밀번호"]]),
    ),
    ...world.rows("issued_accounts").map((a) => a.temp_password_hash),
    ...world.rows("profiles").flatMap((p) => [p.id, p.username]),
  ].filter(Boolean) as string[];
  expect(secrets.length).toBeGreaterThan(20);
  for (const secret of secrets) expect(printed).not.toContain(secret);
});
