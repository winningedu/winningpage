import { describe, expect, test } from "vitest";
import { fakeAdmin, type Row } from "#api/_lib/issued-account/admin.testkit.js";
import { judgeRoster } from "#api/_lib/issued-account/judge.js";

// 이름과 번호는 지어낸 값이다.
const student = (key: string, over: Row = {}) => ({
  key,
  familyKey: "f1",
  role: "student" as const,
  name: "시험학생",
  phone: "010-0000-1001" as string | null,
  guardianPhone: "010-0000-2001" as string | null,
  ...over,
});
const parent = (key: string, over: Row = {}) => ({
  ...student(key),
  role: "parent" as const,
  name: "시험학부모",
  phone: "010-0000-2001" as string | null,
  guardianPhone: null as string | null,
  ...over,
});
const member = (id: string, over: Row = {}): Row => ({
  id,
  name: "시험학생",
  member_type: "student",
  phone: "01000001001",
  guardian_phone: null,
  ...over,
});

const judge = (
  people: ReturnType<typeof student | typeof parent>[],
  tables: Record<string, Row[]> = {},
) => judgeRoster(fakeAdmin(tables).client, people);

describe("명단 판정", () => {
  test("아무도 겹치지 않으면 새 계정이고 아무것도 쓰지 않는다", async () => {
    const admin = fakeAdmin();

    const out = await judgeRoster(admin.client, [student("s1"), parent("p1")]);

    expect(out).toEqual([
      { key: "s1", personKey: "s1", verdict: "new" },
      { key: "p1", personKey: "p1", verdict: "new" },
    ]);
    expect(admin.writes).toEqual([]);
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(admin.createUser).not.toHaveBeenCalled();
  });

  test.each([
    ["phone", { phone: "010-0000-1001", guardian_phone: null }],
    ["guardian_phone", { phone: null, guardian_phone: "010 0000 2001" }],
  ])(
    "이름이 같고 번호가 %s 와 숫자로 같으면 이미 회원이다",
    async (_c, over) => {
      const out = await judge([student("s1")], {
        profiles: [member("m1", over)],
      });

      expect(out[0]).toMatchObject({
        verdict: "already_member",
        profileId: "m1",
      });
    },
  );

  test("발급 행이 있는 회원은 이미 발급함이다", async () => {
    const out = await judge([student("s1")], {
      profiles: [member("m1")],
      issued_accounts: [{ profile_id: "m1" }],
    });

    expect(out[0]).toMatchObject({
      verdict: "already_issued",
      profileId: "m1",
    });
  });

  test.each([
    ["SAME_NUMBER", [member("m1", { name: "시험다른사람" })]],
    [
      "SAME_NUMBER",
      [
        member("m1", {
          name: "시험다른사람",
          phone: null,
          guardian_phone: "01000001001",
        }),
      ],
    ],
    ["SAME_NAME", [member("m1", { phone: "01000009999" })]],
    ["ROLE_MISMATCH", [member("m1", { member_type: "parent" })]],
    [
      "MULTIPLE_MATCH",
      [
        member("m1"),
        member("m2", { phone: null, guardian_phone: "01000002001" }),
      ],
    ],
  ])("%s 는 확인 필요다", async (reason, profiles) => {
    const out = await judge([student("s1")], { profiles });

    expect(out[0]).toMatchObject({ verdict: "needs_review", reason });
  });

  test("자녀가 guardian_phone 에 둔 학부모 번호는 학부모에게 겹침이 아니다", async () => {
    const out = await judge([parent("p1")], {
      profiles: [
        member("m1", {
          name: "시험다른자녀",
          phone: null,
          guardian_phone: "01000002001",
        }),
      ],
    });

    expect(out[0]).toMatchObject({ verdict: "new" });
  });

  test.each([
    ["MISSING_VALUE", student("s1", { name: "  " })],
    ["MISSING_VALUE", student("s1", { phone: null, guardianPhone: null })],
    ["MISSING_VALUE", parent("s1", { phone: "" })],
    ["BAD_FORMAT", student("s1", { phone: "02-000-0000" })],
    ["BAD_FORMAT", student("s1", { guardianPhone: "없음" })],
  ])("%s: 형식과 필수 값", async (reason, person) => {
    const out = await judge([person]);

    expect(out[0]).toMatchObject({ verdict: "needs_review", reason });
  });

  test("같은 이름과 번호의 학부모 행은 한 사람으로 합친다", async () => {
    const out = await judge([
      parent("p1"),
      parent("p2", { familyKey: "f2", phone: "01000002001" }),
    ]);

    expect(out).toEqual([
      { key: "p1", personKey: "p1", verdict: "new" },
      { key: "p2", personKey: "p1", verdict: "new" },
    ]);
  });

  test("학생 번호가 학부모 번호와 같으면 본인 번호가 없는 것으로 본다", async () => {
    const out = await judge([
      student("s1", { phone: "01000002001", guardianPhone: null }),
      parent("p1"),
    ]);

    expect(out.map((o) => o.verdict)).toEqual(["new", "new"]);
  });

  test.each([
    ["SAME_NUMBER", student("s2", { name: "시험둘째" })],
    ["DUPLICATE_ROW", student("s2")],
  ])("명단 안의 %s", async (reason, second) => {
    const out = await judge([student("s1"), second]);

    expect(out.map((o) => o.reason)).toEqual([reason, reason]);
  });

  const linked = (parentId: string) => ({
    parent_child_links: [
      { student_id: "m1", parent_id: parentId, status: "approved" },
    ],
  });

  test("명단 학부모와 다른 학부모가 연결돼 있으면 확인 필요다", async () => {
    const out = await judge([student("s1"), parent("p1")], {
      profiles: [member("m1")],
      ...linked("someone-else"),
    });

    expect(out[0]).toMatchObject({
      verdict: "needs_review",
      reason: "OTHER_PARENT",
      profileId: "m1",
    });
  });

  test("연결된 학부모가 명단 학부모면 그대로다", async () => {
    const out = await judge([student("s1"), parent("p1")], {
      profiles: [
        member("m1"),
        member("m2", {
          name: "시험학부모",
          member_type: "parent",
          phone: "01000002001",
        }),
      ],
      ...linked("m2"),
    });

    expect(out.map((o) => o.verdict)).toEqual([
      "already_member",
      "already_member",
    ]);
  });

  test("표를 읽지 못하면 이름과 번호 없이 던진다", async () => {
    const admin = fakeAdmin();
    admin.errors["profiles.select"] = { message: "시험학생 010-0000-1001" };

    await expect(judgeRoster(admin.client, [student("s1")])).rejects.toThrow(
      "roster judge read failed",
    );
  });
});
