import { describe, expect, test } from "vitest";
import { check } from "./check.js";
import type { RunInput } from "./types.js";
import { fakeWorld, student, workspace } from "./world.testkit.js";

async function runCheck(
  rows: Parameters<typeof workspace>[0],
  world = fakeWorld(),
) {
  const lines: string[] = [];
  const input: RunInput = {
    roster: workspace(rows).roster,
    tenant: "시험기관",
    year: "27",
    period: { start: "2027-01-04", end: "2027-12-31" },
  };
  await check(world.client, input, (line) => lines.push(line));
  return { lines, text: lines.join("\n"), world };
}

describe("check", () => {
  test("판정별 건수와 새 계정이 아닌 줄만 No 로 찍고 DB 에 쓰지 않는다", async () => {
    const world = fakeWorld();
    world.rows("profiles").push({
      id: "p-1",
      name: "학생1",
      member_type: "student",
      phone: "010-0000-1001",
    });
    world.rows("profiles").push({
      id: "p-2",
      name: "부모2",
      member_type: "parent",
      phone: "010-9999-0000",
    });

    const { lines, text } = await runCheck([student(1), student(2)], world);

    expect(text).toContain(
      "판정: new 2, already_issued 0, already_member 1, needs_review 1",
    );
    expect(lines).toContain("1 학생 already_member -");
    expect(lines).toContain("2 학부모 needs_review SAME_NAME");
    expect(lines.filter((l) => / (학생|학부모) /.test(l))).toHaveLength(2);
    expect(world.writes).toEqual([]);
    expect(world.rpc).not.toHaveBeenCalled();
    expect(world.createUser).not.toHaveBeenCalled();
  });

  test("빈 값, 두 번째 학부모, 그룹, 멘토 문제를 줄 번호로 찍는다", async () => {
    const world = fakeWorld();
    world.rows("class_groups").push({
      id: "g-2",
      tenant_id: world.rows("tenants")[0]?.id,
      name: "베타",
      deleted_at: null,
    });

    const { lines } = await runCheck(
      [
        student(1, { 그룹: "없는반" }),
        student(2, { 그룹: "베타" }),
        student(3, { 담당멘토: "다른이" }),
        student(4, { 학년: "", 학생전화: "" }),
        student(5, { 학부모2성함: "둘째", "S/A": "B" }),
      ],
      world,
    );

    expect(lines).toContain(
      "빈 칸: 이름 0, 학생전화 1, 학부모전화 0, 학년 1, 그룹 0, 이용 시작일 0, 이용 종료일 0",
    );
    expect(lines).toContain("4 값 MISSING 학년");
    expect(lines).toContain("학부모2가 있는 줄: 1건 (5)");
    expect(lines).toContain("명단의 그룹이 없는 줄: 1건 (1)");
    expect(lines).toContain("담당 선생님이 있는 반이 하나가 아닌 줄: 1건 (2)");
    expect(lines).toContain("담당멘토가 반 선생님과 다른 줄: 1건 (3)");
    expect(lines).toContain("S/A 값이 S나 A가 아닌 줄: 1건 (5)");
  });

  test("형제의 학부모는 한 사람으로 센다", async () => {
    const same = { 학부모성함: "부모1", 학부모전화: "010-0000-2001" };

    const { text } = await runCheck([student(1), student(2, same)]);

    expect(text).toContain("명단 2줄, 사람 3명");
  });

  test("성함이 빈 형제는 한 사람으로 세고 채운 줄 수만 찍는다", async () => {
    const blank = { 학부모성함: "", 학부모전화: "010-0000-2001" };

    const { lines, text } = await runCheck([
      student(1, blank),
      student(2, blank),
    ]);

    expect(lines).toContain("명단 2줄, 사람 3명");
    expect(lines).toContain(
      "판정: new 3, already_issued 0, already_member 0, needs_review 0",
    );
    expect(lines).toContain("학부모 이름을 채운 줄 2");
    expect(text).not.toContain("학생1");
  });

  test("기관이 없으면 코드만 알린다", async () => {
    const world = fakeWorld();
    world.tables.tenants = [];

    await expect(runCheck([student(1)], world)).rejects.toThrow(
      "TENANT_NOT_FOUND",
    );
  });

  test("DB 오류는 코드만 싣는다", async () => {
    const world = fakeWorld();
    world.errors["class_groups.select"] = {
      code: "42501",
      message: "학생1 010-0000-1001",
    };

    await expect(runCheck([student(1)], world)).rejects.toThrow(
      /^DB_ERROR 42501$/,
    );
  });
});
