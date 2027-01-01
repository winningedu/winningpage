import { beforeEach, describe, expect, test, vi } from "vitest";
import { fakeAdmin, type Row } from "#api/_lib/issued-account/admin.testkit.js";
import { linkAndDesignate } from "#api/_lib/issued-account/family.js";

vi.mock("#api/_lib/premium/notify.js", () => ({
  sendDesignationNotifications: vi.fn(async () => {}),
}));

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [KID1, KID2, MOM, OTHER, TENANT, CLASS] = [1, 2, 3, 4, 5, 6].map(
  uuid,
) as [string, string, string, string, string, string];
const actor = { userId: uuid(9), ip: "203.0.113.7" };

const student = (key: string, profileId: string | null) => ({
  key,
  profileId,
  tenantId: TENANT,
  classId: CLASS,
  grade: "고1" as const,
  startDate: "2027-01-04",
  endDate: "2027-12-31",
  rosterPhone: "01000009999" as string | null,
});
const family = (over: Row = {}) => ({
  parent: { key: "p1", profileId: MOM as string | null },
  students: [student("s1", KID1)],
  ...over,
});
const link = (studentId: string, parentId: string) => ({
  student_id: studentId,
  parent_id: parentId,
  status: "approved",
});

let admin = fakeAdmin();
beforeEach(() => {
  admin = fakeAdmin({
    profiles: [
      { id: KID1, phone: null, guardian_phone: "01000002001" },
      { id: KID2, phone: "010-0000-1002", guardian_phone: null },
    ],
    tenants: [{ id: TENANT, time_zone: "Asia/Kathmandu" }],
  });
  admin.rpc.mockImplementation(async (name) => ({
    data: name === "fn_premium_update" ? 2 : uuid(100),
    error: null,
  }));
});
const calls = (name: string) =>
  admin.rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1] as Row);

describe("가족 연결과 지정", () => {
  test("자녀 둘과 학부모 하나면 연결 둘, 계약 학부모가 같은 지정 둘이다", async () => {
    const out = await linkAndDesignate(
      admin.client,
      actor,
      family({
        students: [student("s1", KID1), student("s2", KID2)],
      }),
    );

    expect(out).toEqual([
      { key: "s1", status: "designated", link: "created" },
      { key: "s2", status: "designated", link: "created" },
    ]);
    expect(admin.tables.parent_child_links).toEqual([
      expect.objectContaining(link(KID1, MOM)),
      expect.objectContaining(link(KID2, MOM)),
    ]);
    expect(calls("fn_premium_designate")).toEqual([
      {
        p_actor: actor.userId,
        p_ip: actor.ip,
        p_student: KID1,
        p_tenant: TENANT,
        p_class: CLASS,
        p_grade: "고1",
        p_start: "2027-01-04",
        p_end: "2027-12-31",
        p_time_zone: "Asia/Kathmandu",
        // 본인 번호가 없으면 학부모 번호다.
        p_phone: "01000002001",
        p_birth_date: null,
        p_contract_parent: MOM,
        p_under14_consent: false,
        p_parent_share_consent: true,
      },
      expect.objectContaining({
        p_student: KID2,
        p_phone: "010-0000-1002",
        p_contract_parent: MOM,
      }),
    ]);
  });

  test.each([
    ["회원 번호", "010-0000-1001", "010-0000-2001", "010-0000-1001"],
    ["회원의 보호자 번호", "", "010-0000-2001", "010-0000-2001"],
    ["명단 번호", null, null, "01000009999"],
    ["빈 글자 두 칸이면 명단 번호", "", "", "01000009999"],
  ])(
    "지정 번호는 %s 이고 회원 정보는 고치지 않는다",
    async (_name, phone, guardian, expected) => {
      const member = { id: KID1, phone, guardian_phone: guardian };
      admin.tables.profiles = [{ ...member }];

      const out = await linkAndDesignate(admin.client, actor, family());

      expect(out[0]?.status).toBe("designated");
      expect(calls("fn_premium_designate")[0]?.p_phone).toBe(expected);
      expect(admin.tables.profiles).toEqual([member]);
    },
  );

  test("같은 승인 연결이 있으면 다시 만들지 않는다", async () => {
    admin.tables.parent_child_links = [link(KID1, MOM)];

    const out = await linkAndDesignate(admin.client, actor, family());

    expect(out).toEqual([
      { key: "s1", status: "designated", link: "existing" },
    ]);
    expect(admin.writes).toEqual([]);
  });

  test("다른 학부모가 연결돼 있으면 지정하지 않는다", async () => {
    admin.tables.parent_child_links = [link(KID1, OTHER)];

    const out = await linkAndDesignate(admin.client, actor, family());

    expect(out).toEqual([
      {
        key: "s1",
        status: "not_designated",
        link: "none",
        code: "OTHER_PARENT",
      },
    ]);
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(admin.writes).toEqual([]);
  });

  test.each([
    [
      "학부모 발급이 안 됐으면",
      { parent: { key: "p1", profileId: null } },
      null,
      "PARENT_NOT_LINKED",
    ],
    ["연결을 넣지 못하면", {}, { message: "x" }, "LINK_FAILED"],
  ])("%s 지정하지 않는다", async (_c, over, insertError, code) => {
    if (insertError) admin.errors["parent_child_links.insert"] = insertError;

    const out = await linkAndDesignate(admin.client, actor, family(over));

    expect(out).toEqual([
      { key: "s1", status: "not_designated", link: "none", code },
    ]);
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  test("명단에 학부모가 없으면 연결 없이 지정한다", async () => {
    const out = await linkAndDesignate(
      admin.client,
      actor,
      family({ parent: null }),
    );

    expect(out).toEqual([{ key: "s1", status: "designated", link: "none" }]);
    expect(calls("fn_premium_designate")[0]).toMatchObject({
      p_contract_parent: null,
    });
  });

  test("학생 발급이 안 됐으면 그 학생만 건너뛴다", async () => {
    const out = await linkAndDesignate(
      admin.client,
      actor,
      family({
        students: [student("s0", null), student("s2", KID2)],
      }),
    );

    expect(out.map((o) => [o.status, o.code])).toEqual([
      ["not_designated", "NOT_ISSUED"],
      ["designated", undefined],
    ]);
  });

  const alreadyDesignated = (contractParentId: string | null) => {
    admin.tables.parent_child_links = [link(KID1, MOM)];
    admin.tables.premium_designations = [
      {
        id: uuid(200),
        student_id: KID1,
        released_at: null,
        version: 1,
        start_date: "2027-01-01",
        end_date: "2027-06-30",
        time_zone: "Pacific/Chatham",
        phone: "01000007777",
        birth_date: "2015-05-05",
        contract_parent_id: contractParentId,
        under14_consent: true,
        parent_share_consent: false,
      },
    ];
    admin.rpc.mockImplementation(async (name) =>
      name === "fn_premium_designate"
        ? {
            data: null,
            error: { code: "WC192", message: "premium_already_designated" },
          }
        : { data: 2, error: null },
    );
  };

  test("이미 지정됐고 계약 학부모가 비었으면 그것만 채운다", async () => {
    alreadyDesignated(null);

    const out = await linkAndDesignate(admin.client, actor, family());

    expect(out).toEqual([
      { key: "s1", status: "parent_filled", link: "existing" },
    ]);
    expect(calls("fn_premium_update")).toEqual([
      {
        p_actor: actor.userId,
        p_ip: actor.ip,
        p_designation: uuid(200),
        p_version: 1,
        p_start: "2027-01-01",
        p_end: "2027-06-30",
        p_time_zone: "Pacific/Chatham",
        p_phone: "01000007777",
        p_birth_date: "2015-05-05",
        p_contract_parent: MOM,
        p_under14_consent: true,
        p_parent_share_consent: false,
      },
    ]);
  });

  test("이미 지정됐고 계약 학부모가 있으면 두고 건너뛴다", async () => {
    alreadyDesignated(OTHER);

    const out = await linkAndDesignate(admin.client, actor, family());

    expect(out).toEqual([
      { key: "s1", status: "already_designated", link: "existing" },
    ]);
    expect(calls("fn_premium_update")).toEqual([]);
  });

  test("지정이 거절되면 코드만 싣고 다음 학생을 계속한다", async () => {
    admin.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "WC191", message: "premium_class_invalid" },
    });

    const out = await linkAndDesignate(
      admin.client,
      actor,
      family({
        students: [student("s1", KID1), student("s2", KID2)],
      }),
    );

    expect(out).toEqual([
      {
        key: "s1",
        status: "not_designated",
        link: "created",
        code: "PREMIUM_CLASS_INVALID",
      },
      { key: "s2", status: "designated", link: "created" },
    ]);
  });

  test("모르는 오류는 원문 없이 DESIGNATION_FAILED 다", async () => {
    admin.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "XX000", message: "시험학생 01000002001" },
    });

    const out = await linkAndDesignate(admin.client, actor, family());

    expect(out[0]).toEqual({
      key: "s1",
      status: "not_designated",
      link: "created",
      code: "DESIGNATION_FAILED",
    });
  });
});
