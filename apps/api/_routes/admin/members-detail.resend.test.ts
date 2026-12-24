// POST /api/admin/members/:id/messages/:logId/resend: 프리미엄 알림톡 실패 이력의 재발송. 벤더 호출은 가짜다.

import type { MemberMessages } from "@winning/shared/members/detail.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  type SectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import {
  MEMBER_ID,
  OTHER_ID,
  seedMembersDb,
} from "#api/_lib/members/membersTestKit.js";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
  fetch: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (name: string) => process.env[name] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: kit.fetch }));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/members/:id/messages/:logId/resend" };
const resend = (logId: number, id = MEMBER_ID) =>
  callRoute(route, { method: "POST", query: { id, logId: String(logId) } });

const STUDENT = "student-1";
const EVENT = `N-04:${MEMBER_ID}:material-1`;

const failed = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  profile_id: MEMBER_ID,
  template_key: "premiumGuide",
  status: "failed",
  dedupe_key: EVENT,
  ...extra,
});

/** 회원은 계약 학부모다. */
const tables = () => ({
  profiles: [
    { id: MEMBER_ID, name: "김부모", phone: "01000000002" },
    { id: STUDENT, name: "김하늘", phone: "01000000001" },
  ],
  alimtalk_send_logs: [
    failed(1),
    failed(2, { dedupe_key: `${EVENT}:resend:1700000000000` }),
    failed(3, { status: "sent", dedupe_key: `N-04:${MEMBER_ID}:material-0` }),
    failed(4, { profile_id: OTHER_ID }),
    failed(5, { template_key: "dailyReport" }),
    failed(6, { dedupe_key: `N-04:${MEMBER_ID}:gone` }),
  ],
  premium_notifications: [
    {
      id: "n1",
      recipient_id: MEMBER_ID,
      student_id: STUDENT,
      designation_id: "designation-1",
      notification_id: "N-04",
      event_key: EVENT,
    },
  ],
  premium_designations: [
    {
      id: "designation-1",
      contract_parent_id: MEMBER_ID,
      parent_share_consent: true,
      released_at: null,
      start_date: "2027-01-05",
      end_date: "2027-12-31",
    },
  ],
  parent_child_links: [
    { parent_id: MEMBER_ID, student_id: STUDENT, status: "approved" },
  ],
  premium_materials: [
    { id: "material-1", item: "학교", created_at: "2026-03-02T00:00:00Z" },
  ],
});

const logs = () => kit.db.tables.alimtalk_send_logs ?? [];
const sentTo = () =>
  kit.fetch.mock.calls.map(([, init]) =>
    new URLSearchParams(init.body as string).get("receiver_1"),
  );

/** 학부모 판정(DB 함수)이 받은 값. */
let judged: unknown[];
let canView: boolean;

const designation = () => kit.db.tables.premium_designations?.[0] ?? {};

beforeEach(() => {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, "edit", tables());
  judged = [];
  canView = true;
  kit.state.rpc.fn_premium_parent_can_view = (args: unknown) => {
    judged.push(args);
    return { data: canView, error: null };
  };
  kit.fetch.mockReset().mockResolvedValue({
    status: 200,
    text: async () => JSON.stringify({ code: 0, info: { mid: "1" } }),
  });
  vi.stubEnv("SITE", "winning");
  vi.stubEnv("ALIGO_CHANNEL", "");
  vi.stubEnv("ALIGO_DRY_RUN", "");
  vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
  vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "tpl-guide");
  vi.stubEnv("ALIGO_TPL_PREMIUM_DESIGNATED", "tpl-designated");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/admin/members/:id/messages/:logId/resend", () => {
  test("알림 행으로 변수를 다시 만들어 그 이력의 id 를 붙인 dedupeKey 로 보낸다", async () => {
    expect((await resend(1)).status).toBe(204);

    expect(sentTo()).toEqual(["01000000002"]);
    expect(logs().at(-1)).toMatchObject({
      profile_id: MEMBER_ID,
      status: "sent",
      dedupe_key: `${EVENT}:resend:1`,
    });
  });

  test("재발송이 실패한 이력은 원래 event_key 로 다시 보낸다", async () => {
    expect((await resend(2)).status).toBe(204);

    expect(logs().at(-1)?.dedupe_key).toBe(`${EVENT}:resend:2`);
  });

  test.each([
    ["성공 이력", 3],
    ["다른 회원의 이력", 4],
    ["프리미엄이 아닌 템플릿", 5],
    ["알림 행이 없는 이력", 6],
    ["없는 이력", 99],
  ])("%s 은 404 이고 보내지 않는다", async (_name, logId) => {
    const r = await resend(logId);

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(kit.fetch).not.toHaveBeenCalled();
  });

  test("템플릿 코드가 비면 보내지 않고 이력도 없이 이유를 말하는 409 이다", async () => {
    vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "");

    const r = await resend(1);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
    expect(JSON.stringify(r.body)).toContain("템플릿 코드");

    expect(kit.fetch).not.toHaveBeenCalled();
    expect(logs()).toHaveLength(6);
  });

  test("받는 사람의 휴대폰이 없으면 이력 없이 이유를 말하는 409 이다", async () => {
    for (const profile of kit.db.tables.profiles ?? []) {
      if (profile.id === MEMBER_ID) profile.phone = null;
    }

    const r = await resend(1);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
    expect(JSON.stringify(r.body)).toContain("휴대폰 번호가 없어");
    expect(kit.fetch).not.toHaveBeenCalled();
    expect(logs()).toHaveLength(6);
  });

  test("발송 이력은 시간 초과로 실패한 건을 갔을 수 있음으로 알린다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.fetch.mockRejectedValue(
      new DOMException("aborted due to timeout", "TimeoutError"),
    );
    await resend(1);

    const r = await callRoute(
      { app, path: "/api/admin/members/:id/messages" },
      { method: "GET", query: { id: MEMBER_ID } },
    );

    const items = (r.body as MemberMessages).items;
    expect(items.filter((item) => item.maybe_delivered)).toMatchObject([
      { provider_message: "벤더 응답 시간 초과, 보냈을 수 있음" },
    ]);
    expect(items.find((item) => item.id === 1)?.maybe_delivered).toBe(false);
  });

  test("벤더가 실패하면 500 problem 이고 실패 이력이 남는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.fetch.mockRejectedValue(new Error("network down"));

    const r = await resend(1);

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
    expect(logs().at(-1)).toMatchObject({ status: "failed" });
    expect(logs()).toHaveLength(7);
  });

  test("members 보기 권한만으로는 403 이고 보내지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "view", tables());

    expect((await resend(1)).status).toBe(403);
    expect(kit.fetch).not.toHaveBeenCalled();
  });

  test("자료 알림은 자료를 만든 때로 학부모 판정을 다시 묻는다", async () => {
    await resend(1);

    expect(judged).toEqual([
      {
        p_parent: MEMBER_ID,
        p_student: STUDENT,
        p_from: "2026-03-02T00:00:00Z",
        p_to: "2026-03-02T00:00:00Z",
      },
    ]);
  });

  test.each([
    [
      "계약 학부모가 바뀌면",
      () => (designation().contract_parent_id = OTHER_ID),
    ],
    ["지정이 해제되면", () => (designation().released_at = "2026-04-01")],
    [
      "선택 동의를 철회하면",
      () => (designation().parent_share_consent = false),
    ],
    ["연결이 끊기면", () => (kit.db.tables.parent_child_links = [])],
    ["학부모 판정이 거절하면", () => (canView = false)],
  ])("%s 409 이고 보내지 않는다", async (_name, change) => {
    change();

    const r = await resend(1);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
    expect(kit.fetch).not.toHaveBeenCalled();
    expect(logs()).toHaveLength(6);
  });

  test("지정 알림은 선택 동의가 없어도 계약 학부모에게 다시 보낸다", async () => {
    const key = `N-01:${MEMBER_ID}:designation-1`;
    logs().push(
      failed(7, { template_key: "premiumDesignated", dedupe_key: key }),
    );
    kit.db.tables.premium_notifications?.push({
      id: "n2",
      recipient_id: MEMBER_ID,
      student_id: STUDENT,
      designation_id: "designation-1",
      notification_id: "N-01",
      event_key: key,
    });
    designation().parent_share_consent = false;
    canView = false;

    expect((await resend(7)).status).toBe(204);
    expect(sentTo()).toEqual(["01000000002"]);
  });

  test("종료 예고(N-03)는 event_key 의 종료일과 남은 일수로 다시 보낸다", async () => {
    vi.stubEnv("ALIGO_TPL_PREMIUM_PERIOD_ENDING", "tpl-ending");
    const key = `N-03:${MEMBER_ID}:designation-1_2027-12-31_30`;
    logs().push(failed(10, { template_key: "premiumEnding", dedupe_key: key }));
    kit.db.tables.premium_notifications?.push({
      id: "n4",
      recipient_id: MEMBER_ID,
      student_id: STUDENT,
      designation_id: "designation-1",
      notification_id: "N-03",
      event_key: key,
    });
    designation().parent_share_consent = false;
    canView = false;

    expect((await resend(10)).status).toBe(204);

    const message = new URLSearchParams(
      kit.fetch.mock.calls[0]?.[1].body as string,
    ).get("message_1");
    expect(message).toBe(
      ALIMTALK_TEMPLATES.premiumEnding.build({
        학생명: "김하늘",
        남은일수: "30",
        종료일: "2027년 12월 31일",
      }),
    );
  });

  test.each([
    ["계약 학부모", STUDENT],
    ["학생", MEMBER_ID],
  ])(
    "종료일이 바뀐 지난 종료 예고(N-03)는 %s에게 409 이고 보내지 않는다",
    async (_name, studentId) => {
      vi.stubEnv("ALIGO_TPL_PREMIUM_PERIOD_ENDING", "tpl-ending");
      const key = `N-03:${MEMBER_ID}:designation-1_2027-12-31_30`;
      logs().push(
        failed(10, { template_key: "premiumEnding", dedupe_key: key }),
      );
      kit.db.tables.premium_notifications?.push({
        id: "n4",
        recipient_id: MEMBER_ID,
        student_id: studentId,
        designation_id: "designation-1",
        notification_id: "N-03",
        event_key: key,
      });
      designation().end_date = "2028-01-30";

      const r = await resend(10);

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
      expect(kit.fetch).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["원본이 성공한", EVENT, 2],
    ["재발송이 성공한", `${EVENT}:resend:1700000000001`, 1],
  ])("%s 알림은 409 이고 다시 보내지 않는다", async (_name, key, logId) => {
    logs().push(failed(8, { status: "sent", dedupe_key: key }));

    const r = await resend(logId);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
    expect(kit.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ["N-01", "premiumDesignated", "designation-1"],
    ["N-13", "premiumConsultantChanged", "change-1"],
  ])(
    "해제된 지정의 %s 은 학생에게도 409 이고 보내지 않는다",
    async (notificationId, templateKey, event) => {
      const key = `${notificationId}:${MEMBER_ID}:${event}`;
      logs().push(failed(9, { template_key: templateKey, dedupe_key: key }));
      kit.db.tables.premium_notifications?.push({
        id: "n3",
        recipient_id: MEMBER_ID,
        student_id: MEMBER_ID,
        designation_id: "designation-1",
        notification_id: notificationId,
        event_key: key,
      });
      designation().released_at = "2026-04-01";

      const r = await resend(9);

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
      expect(kit.fetch).not.toHaveBeenCalled();
    },
  );
});

describe("지난 담당 컨설턴트 변경(N-13) 재발송", () => {
  beforeEach(() => {
    vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULTANT_CHANGED", "tpl-changed");
    logs().push(
      failed(7, {
        template_key: "premiumConsultantChanged",
        dedupe_key: `N-13:${MEMBER_ID}:change-1`,
      }),
    );
    kit.db.tables.premium_notifications?.push({
      id: "n13",
      recipient_id: MEMBER_ID,
      student_id: STUDENT,
      designation_id: "designation-1",
      notification_id: "N-13",
      event_key: `N-13:${MEMBER_ID}:change-1`,
    });
    Object.assign(kit.db.tables, {
      enrollment_changes: [
        { id: "change-1", tenant_id: "tenant-1", to_class_id: "class-B" },
      ],
      tenants: [{ id: "tenant-1", school_year: 2027 }],
      student_enrollments: [
        {
          student_id: STUDENT,
          tenant_id: "tenant-1",
          school_year: 2027,
          class_id: "class-B",
        },
      ],
      teacher_class_assignments: [
        { class_id: "class-B", teacher_id: "teacher-1" },
      ],
      teachers: [{ id: "teacher-1", name: "박담임" }],
    });
  });

  test("바뀐 반이 지금 반이면 다시 보낸다", async () => {
    expect((await resend(7)).status).toBe(204);
    expect(sentTo()).toEqual(["01000000002"]);
  });

  test("학생이 그 뒤에 다른 반이 됐으면 409 이고 보내지 않는다", async () => {
    Object.assign(kit.db.tables.student_enrollments?.[0] ?? {}, {
      class_id: "class-C",
    });

    expect((await resend(7)).status).toBe(409);
    expect(kit.fetch).not.toHaveBeenCalled();
  });
});

test.each([
  ["N-04", "premiumGuide"],
  ["N-06", "premiumReport"],
])(
  "해제된 지정의 자료 알림(%s)은 학생에게도 다시 보내지 않는다",
  async (type, templateKey) => {
    const event = `${type}:${MEMBER_ID}:material-1`;
    vi.stubEnv("ALIGO_TPL_PREMIUM_REPORT", "tpl-report");
    Object.assign(logs()[0] ?? {}, {
      template_key: templateKey,
      dedupe_key: event,
    });
    Object.assign(kit.db.tables.premium_notifications?.[0] ?? {}, {
      student_id: MEMBER_ID,
      notification_id: type,
      event_key: event,
    });
    Object.assign(designation(), {
      phone: "01000000001",
      released_at: "2027-02-01T00:00:00Z",
    });

    expect((await resend(1)).status).toBe(409);
    expect(kit.fetch).not.toHaveBeenCalled();
  },
);

describe("상담 요청(N-07) 재발송의 받는 사람", () => {
  let assigned: boolean;
  let level: string;

  beforeEach(() => {
    assigned = false;
    level = "none";
    vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULT", "tpl-consult");
    const event = `N-07:${MEMBER_ID}:1`;
    logs().push(
      failed(7, { template_key: "premiumConsult", dedupe_key: event }),
    );
    kit.db.tables.premium_notifications?.push({
      id: "n7",
      recipient_id: MEMBER_ID,
      student_id: STUDENT,
      designation_id: "designation-1",
      notification_id: "N-07",
      event_key: event,
    });
    Object.assign(kit.db.tables, {
      premium_consult_requests: [{ id: 1, service: "재등록" }],
      admin_members: [{ profile_id: MEMBER_ID, status: "active" }],
    });
    kit.state.rpc.fn_premium_is_assigned = () => ({
      data: assigned,
      error: null,
    });
    const own = kit.state.rpc.fn_admin_effective_permissions;
    kit.state.rpc.fn_admin_effective_permissions = (
      args: Record<string, unknown>,
    ) =>
      args.p_profile_id === MEMBER_ID
        ? {
            data: [{ resource_key: "premiumDesignations", level }],
            error: null,
          }
        : (own?.(args) ?? { data: [], error: null });
  });

  test("지금도 담당 컨설턴트면 다시 보낸다", async () => {
    assigned = true;

    expect((await resend(7)).status).toBe(204);
    expect(sentTo()).toEqual(["01000000002"]);
  });

  test("지금도 프리미엄 지정 권한이 있는 관리자면 다시 보낸다", async () => {
    level = "view";

    expect((await resend(7)).status).toBe(204);
  });

  test("담당도 아니고 권한도 없으면 409 이고 보내지 않는다", async () => {
    expect((await resend(7)).status).toBe(409);
    expect(kit.fetch).not.toHaveBeenCalled();
  });

  test("권한이 남아 있어도 비활성 관리자면 409 이다", async () => {
    level = "edit";
    Object.assign(kit.db.tables.admin_members?.[0] ?? {}, {
      status: "inactive",
    });

    expect((await resend(7)).status).toBe(409);
  });
});

test("같은 실패 이력은 한 번만 다시 보내고 두 번째는 409 이다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  kit.fetch.mockRejectedValue(new Error("network down"));
  expect((await resend(1)).status).toBe(500);

  const second = await resend(1);

  expect(second.status).toBe(409);
  expect(second.body).toMatchObject({ code: "RESEND_NOT_ALLOWED" });
  expect(kit.fetch).toHaveBeenCalledTimes(1);
});

test("발송 성공 이력이 1000건을 넘어도 이미 간 알림은 다시 보내지 않는다", async () => {
  for (let id = 100; id < 1200; id += 1) {
    logs().push(failed(id, { status: "sent", dedupe_key: `other:${id}` }));
  }
  logs().push(failed(2000, { status: "sent", dedupe_key: EVENT }));

  expect((await resend(1)).status).toBe(409);
  expect(kit.fetch).not.toHaveBeenCalled();
});

test("앞부분만 같은 다른 사건의 성공 이력은 재발송을 막지 않는다", async () => {
  logs().push(failed(100, { status: "sent", dedupe_key: `${EVENT}0` }));

  expect((await resend(1)).status).toBe(204);
});

describe("발송 이력의 재발송 가능 여부(can_resend)", () => {
  test("서버가 재발송을 받는 실패 이력만 참이다", async () => {
    logs().push(
      failed(20, { dedupe_key: null }),
      failed(21, { dedupe_key: `N-04:${MEMBER_ID}:material-9` }),
      failed(22, {
        status: "sent",
        dedupe_key: `N-04:${MEMBER_ID}:material-9:resend:21`,
      }),
    );

    const r = await callRoute(
      { app, path: "/api/admin/members/:id/messages" },
      { query: { id: MEMBER_ID } },
    );

    const { items } = r.body as MemberMessages;
    const byId = Object.fromEntries(
      items.map((item) => [item.id, item.can_resend]),
    );
    expect(byId).toMatchObject({
      1: true, // 프리미엄 실패 이력
      2: true, // 재발송이 다시 실패한 이력
      3: false, // 성공
      5: false, // 프리미엄이 아닌 템플릿
      20: false, // dedupeKey 가 없어 알림 행을 못 찾는다
      21: false, // 같은 알림이 뒤에 재발송으로 갔다
      22: false,
    });
    expect(items[0]).not.toHaveProperty("dedupe_key");
  });
});
