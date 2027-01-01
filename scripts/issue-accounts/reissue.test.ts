import { existsSync, readdirSync } from "node:fs";
import { verifyTempPassword } from "@winning/api/_lib/console/teacherAccounts.js";
import { describe, expect, test } from "vitest";
import { reissue } from "./reissue.js";
import {
  fakeWorld,
  issueFiles,
  OPERATOR_EMAIL,
  student,
  watchStartRow,
  workspace,
} from "./world.testkit.js";

const ID = "wp27ABCD";
const PROFILE = "20000000-0000-4000-8000-000000000001";

function issuedWorld() {
  const world = fakeWorld();
  world.rows("profiles").push({
    id: PROFILE,
    username: ID,
    name: "학생1",
    member_type: "student",
    time_zone: "Pacific/Kiritimati",
  });
  world.rows("issued_accounts").push({ profile_id: PROFILE });
  return world;
}

async function run(
  world: ReturnType<typeof fakeWorld>,
  loginId: string,
  out = workspace([student(1)]).out,
  operator = OPERATOR_EMAIL,
) {
  const lines: string[] = [];
  const code = await reissue(
    world.client,
    { loginId, operator, out },
    {
      print: (line) => lines.push(line),
      confirmWrite: async () => {},
    },
  );
  return { code, lines, text: lines.join("\n"), out };
}

describe("reissue", () => {
  test("새 임시 비밀번호를 파일에 먼저 쓰고 다시 발급한다", async () => {
    const world = issuedWorld();
    const out = workspace([student(1)]).out;
    const rpc = world.rpc.getMockImplementation() as NonNullable<
      ReturnType<(typeof world)["rpc"]["getMockImplementation"]>
    >;
    let before: Record<string, string>[] | undefined;
    let hash = "";
    world.rpc.mockImplementation(async (name, args) => {
      before = issueFiles(out)[0];
      hash = args.p_temp_hash as string;
      return rpc(name, args);
    });

    const result = await run(world, "wp27abcd", out);

    expect(result.code).toBe(0);
    const [file = []] = issueFiles(out);
    expect(before?.[0]?.["임시 비밀번호"]).toBe(file[0]?.["임시 비밀번호"]);
    expect(file[0]).toMatchObject({
      구분: "학생",
      이름: "학생1",
      아이디: ID,
      안내: "새 임시 비밀번호",
    });
    expect(file[0]?.만료일).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      await verifyTempPassword(file[0]?.["임시 비밀번호"] as string, hash),
    ).toBe(true);
    expect(world.updateUserById).toHaveBeenCalledTimes(1);
    for (const secret of [ID, "학생1", PROFILE, file[0]?.["임시 비밀번호"]]) {
      expect(result.text).not.toContain(secret);
    }
  });

  test("파일을 쓰기 전에 누가 어떤 파일로 실행하는지 남긴다", async () => {
    const world = issuedWorld();
    const out = workspace([student(1)]).out;
    const startRow = watchStartRow(world, out);

    const result = await run(world, ID, out);

    expect(startRow.files).toEqual([]);
    const [name] = readdirSync(out);
    expect(world.rows("admin_access_logs")).toEqual([
      {
        actor_kind: "hq",
        actor_login_id: "uwellnow",
        resource_key: "issuedAccounts",
        action: "account_reissue",
        row_count: 1,
        reason: "임시 비밀번호 다시 만들기",
        meta: { operator: OPERATOR_EMAIL, run: name },
      },
    ]);
    expect(world.rpc.mock.calls[0]?.[1]).toMatchObject({
      p_actor: null,
      p_ip: null,
    });
    expect(result.text).not.toContain(OPERATOR_EMAIL);
  });

  test("작업자가 uwellnow 가 아니면 아무것도 쓰지 않는다", async () => {
    const world = issuedWorld();
    const out = workspace([student(1)]).out;

    await expect(run(world, ID, out, "someone@example.com")).rejects.toThrow(
      /^OPERATOR_NOT_UWELLNOW$/,
    );
    expect(world.writes).toEqual([]);
    expect(world.rpc).not.toHaveBeenCalled();
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });

  test("시작 기록을 넣지 못하면 코드로 멈추고 파일도 새 비밀번호도 만들지 않는다", async () => {
    const world = issuedWorld();
    world.errors["admin_access_logs.insert"] = { code: "23514" };
    const out = workspace([student(1)]).out;

    await expect(run(world, ID, out)).rejects.toThrow(/^DB_ERROR 23514$/);
    expect(world.rpc).not.toHaveBeenCalled();
    expect(world.updateUserById).not.toHaveBeenCalled();
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });

  test.each(["wp27ZZZZ", "teacher1", "wp27ab%"])(
    "발급 계정이 아닌 %s 는 아무것도 쓰지 않는다",
    async (loginId) => {
      const world = issuedWorld();
      world.rows("profiles").push({ id: "t-1", username: "teacher1" });

      const result = await run(world, loginId);

      expect(result.code).toBe(1);
      expect(result.lines).toContain("not_issued");
      expect(world.rpc).not.toHaveBeenCalled();
      expect(existsSync(result.out) ? readdirSync(result.out) : []).toEqual([]);
    },
  );

  test("실패하면 파일에 다시 실행하라고 적고 코드만 찍는다", async () => {
    const world = issuedWorld();
    world.updateUserById.mockResolvedValue({ error: { message: ID } });

    const result = await run(world, ID);

    expect(result.code).toBe(1);
    expect(result.lines).toContain("failed AUTH_FAILED");
    expect(result.text).not.toContain(ID);
    expect(issueFiles(result.out)[0]?.[0]?.안내).toBe(
      "다시 발급이 끝나지 않았습니다. 같은 명령을 다시 실행해야 합니다",
    );
  });
});
