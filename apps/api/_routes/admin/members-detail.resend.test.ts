// POST /api/admin/members/:id/messages/:logId/resend: 프리미엄 알림톡 실패 이력의 재발송. 벤더 호출은 가짜다.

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
    failed(3, { status: "sent" }),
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
  premium_materials: [
    { id: "material-1", item: "학교", created_at: "2026-03-02T00:00:00Z" },
  ],
});

const logs = () => kit.db.tables.alimtalk_send_logs ?? [];
const sentTo = () =>
  kit.fetch.mock.calls.map(([, init]) =>
    new URLSearchParams(init.body as string).get("receiver_1"),
  );

beforeEach(() => {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, "edit", tables());
  kit.fetch.mockReset().mockResolvedValue({
    status: 200,
    text: async () => JSON.stringify({ code: 0, info: { mid: "1" } }),
  });
  vi.stubEnv("SITE", "winning");
  vi.stubEnv("ALIGO_CHANNEL", "");
  vi.stubEnv("ALIGO_DRY_RUN", "");
  vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
  vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "tpl-guide");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/admin/members/:id/messages/:logId/resend", () => {
  test("알림 행으로 변수를 다시 만들어 새 dedupeKey 로 보낸다", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1800000000000);

    expect((await resend(1)).status).toBe(204);

    expect(sentTo()).toEqual(["01000000002"]);
    expect(logs().at(-1)).toMatchObject({
      profile_id: MEMBER_ID,
      status: "sent",
      dedupe_key: `${EVENT}:resend:1800000000000`,
    });
  });

  test("재발송이 실패한 이력은 원래 event_key 로 다시 보낸다", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1800000000000);

    expect((await resend(2)).status).toBe(204);

    expect(logs().at(-1)?.dedupe_key).toBe(`${EVENT}:resend:1800000000000`);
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

  test("템플릿 코드가 비면 보내지 않고 이력도 없이 500 이다", async () => {
    vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "");

    expect((await resend(1)).status).toBe(500);

    expect(kit.fetch).not.toHaveBeenCalled();
    expect(logs()).toHaveLength(6);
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
});
