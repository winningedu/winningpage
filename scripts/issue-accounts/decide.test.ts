import { describe, expect, test } from "vitest";
import { decide, parseConfirm } from "./decide.js";
import type { Person } from "./plan.js";

const person = (
  no: string,
  role: Person["role"],
  verdict: Person["judgement"]["verdict"],
  reason?: Person["judgement"]["reason"],
) =>
  ({
    key: `${no}:${role}`,
    no,
    role,
    name: "이름",
    judgement: {
      key: `${no}:${role}`,
      personKey: `${no}:${role}`,
      verdict,
      ...(reason ? { reason } : {}),
      ...(verdict.startsWith("already") ? { profileId: "p-1" } : {}),
    },
  }) as Person;

const none = new Map<string, string[]>();
const codes = (result: ReturnType<typeof decide>) =>
  result.blocked.map((b) => `${b.no} ${b.role} ${b.code}`);

describe("parseConfirm", () => {
  test("No=existing, No=new 를 읽고 역할을 붙일 수 있다", () => {
    expect(parseConfirm("16=existing, 9:student=new")).toEqual([
      { no: "16", role: null, choice: "existing" },
      { no: "9", role: "student", choice: "new" },
    ]);
  });

  test("다른 모양은 거절한다", () => {
    for (const text of ["16", "16=yes", "a=new", "9:other=new"]) {
      expect(() => parseConfirm(text)).toThrow("BAD_CONFIRM");
    }
  });
});

describe("decide", () => {
  test("새 계정과 이미 발급한 사람은 확인 없이 정해진다", () => {
    const { decisions, blocked } = decide(
      [person("1", "student", "new"), person("2", "student", "already_issued")],
      [],
      none,
    );

    expect(blocked).toEqual([]);
    expect(decisions.get("1:student")).toEqual({ action: "issue" });
    expect(decisions.get("2:student")).toEqual({
      action: "issued_before",
      profileId: "p-1",
    });
  });

  test("이미 회원은 existing 으로만 확인한다", () => {
    const people = [person("1", "student", "already_member")];

    expect(codes(decide(people, [], none))).toEqual([
      "1 student CONFIRM_REQUIRED",
    ]);
    expect(codes(decide(people, parseConfirm("1=new"), none))).toEqual([
      "1 student CANNOT_ISSUE_NEW",
    ]);
    expect(
      decide(people, parseConfirm("1=existing"), none).decisions.get(
        "1:student",
      ),
    ).toEqual({ action: "existing", profileId: "p-1" });
  });

  test("이름만 같은 줄은 new 면 새로 내고 existing 이면 그 회원을 쓴다", () => {
    const people = [person("9", "parent", "needs_review", "SAME_NAME")];
    const found = new Map([["9:parent", ["p-9"]]]);

    expect(codes(decide(people, [], found))).toEqual(["9 parent SAME_NAME"]);
    expect(
      decide(people, parseConfirm("9=new"), found).decisions.get("9:parent"),
    ).toEqual({ action: "issue" });
    expect(
      decide(people, parseConfirm("9=existing"), found).decisions.get(
        "9:parent",
      ),
    ).toEqual({ action: "existing", profileId: "p-9" });
  });

  test("같은 이름의 회원이 하나가 아니면 existing 을 쓸 수 없다", () => {
    const people = [person("9", "parent", "needs_review", "SAME_NAME")];

    for (const found of [[], ["a", "b"]]) {
      const result = decide(
        people,
        parseConfirm("9=existing"),
        new Map([["9:parent", found]]),
      );
      expect(codes(result)).toEqual(["9 parent CANNOT_USE_EXISTING"]);
    }
  });

  test("다른 이유의 확인 필요는 플래그로 넘길 수 없다", () => {
    const result = decide(
      [person("3", "student", "needs_review", "SAME_NUMBER")],
      parseConfirm("3=new"),
      none,
    );

    expect(codes(result)).toEqual(["3 student SAME_NUMBER"]);
  });

  test("한 줄에 확인할 사람이 둘이면 역할을 붙여야 한다", () => {
    const people = [
      person("4", "student", "needs_review", "SAME_NAME"),
      person("4", "parent", "needs_review", "SAME_NAME"),
    ];

    expect(codes(decide(people, parseConfirm("4=new"), none))).toEqual([
      "4 student NAME_THE_ROLE",
      "4 parent NAME_THE_ROLE",
    ]);
    expect(
      decide(people, parseConfirm("4:student=new,4:parent=new"), none).blocked,
    ).toEqual([]);
  });

  test("명단에 없는 No 를 확인하면 멈춘다", () => {
    expect(() =>
      decide([person("1", "student", "new")], parseConfirm("7=new"), none),
    ).toThrow("UNKNOWN_CONFIRM_NO 7");
  });
});
