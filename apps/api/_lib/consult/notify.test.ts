// 새 문의 접수 담당자 알림톡. 받는 사람은 app_settings 의 직원 id 목록이고, 직원마다 profiles 의 번호와 시간대를 읽는다.
// 번호나 시간대가 없거나 관리자가 아니면 그 직원만 건너뛰고, 어떤 경우에도 던지지 않으며 로그에 번호를 남기지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/messaging/alimtalkSend.js", () => ({ sendAndLog: send }));

import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";
import {
  CONSULT_ALERT_RECIPIENTS_KEY,
  notifyConsultReceived,
} from "#api/_lib/consult/notify.js";

const STAFF_1 = "00000000-0000-4000-8000-0000000000a1";
const STAFF_2 = "00000000-0000-4000-8000-0000000000a2";

const INPUT = {
  route: "qnaIntro" as const,
  table: "qna_posts" as const,
  rowId: "r1",
  applicantName: "김상담",
  receivedAt: "2026-12-01T06:05:00.000Z",
  authorId: null as string | null,
};
let kit: KitState;
let db: SupabaseClient;
let logs: string[];

interface Staff {
  id: string;
  phone?: string | null;
  timeZone?: string | null;
  active?: boolean;
}

/** 받는 사람 목록 한 키와 직원별 관리자 여부, 프로필을 채운다. */
function seedRecipients(staff: Staff[]) {
  kit.rows.app_settings = (filters) =>
    filters.key === CONSULT_ALERT_RECIPIENTS_KEY
      ? { value: staff.map((s) => s.id) }
      : null;
  kit.rows.admin_member_directory = (filters) =>
    matchRows(
      staff
        .filter((s) => s.active !== false)
        .map((s) => ({ profile_id: s.id, status: "active" })),
      filters,
    );
  kit.rows.profiles = (filters) =>
    matchRows(
      staff.map((s) => ({
        id: s.id,
        phone: s.phone === undefined ? "010-9999-8888" : s.phone,
        time_zone: s.timeZone === undefined ? "Asia/Seoul" : s.timeZone,
      })),
      filters,
    );
}

beforeEach(() => {
  kit = createKitState();
  db = createFakeAdmin(kit) as unknown as SupabaseClient;
  vi.stubEnv("SITE", "winning");
  seedRecipients([{ id: STAFF_1 }]);
  send.mockReset();
  send.mockResolvedValue({ status: "sent", logId: 1 });
  logs = [];
  const capture = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("notifyConsultReceived", () => {
  test("고른 직원의 번호로 그 직원 시간대 접수 일시를 채워 보낸다", async () => {
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();

    expect(send).toHaveBeenCalledWith({
      supabaseAdmin: db,
      templateKey: "consultReceived",
      phone: "010-9999-8888",
      profileId: STAFF_1,
      variables: {
        접수경로: "온라인문의 도입 문의",
        신청자명: "김상담",
        접수일시: "2026년 12월 1일 오후 3:05",
      },
      dedupeKey: `consultReceived:qna_posts:r1:${STAFF_1}`,
    });
  });

  test.each([
    ["위닝", "winning", "프리미엄 상담 신청"],
    ["스쿨멘토", "schoolmentor", "이용안내 도입 문의"],
  ])("%s 의 상담 신청 접수 경로", async (_name, site, label) => {
    vi.stubEnv("SITE", site);
    await notifyConsultReceived(db, {
      ...INPUT,
      route: "consultRequest",
      table: "premium_consult_requests",
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: expect.objectContaining({ 접수경로: label }),
        dedupeKey: `consultReceived:premium_consult_requests:r1:${STAFF_1}`,
      }),
    );
  });

  test("고른 직원이 여럿이면 직원마다 자기 번호와 시간대로 따로 보낸다", async () => {
    seedRecipients([
      { id: STAFF_1 },
      { id: STAFF_2, phone: "010-1111-2222", timeZone: "America/New_York" },
    ]);
    await notifyConsultReceived(db, INPUT);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: "010-1111-2222",
        profileId: STAFF_2,
        variables: expect.objectContaining({
          접수일시: "2026년 12월 1일 오전 1:05",
        }),
        dedupeKey: `consultReceived:qna_posts:r1:${STAFF_2}`,
      }),
    );
  });

  test.each([
    ["키가 없음", null],
    ["빈 목록", []],
    ["배열이 아닌 값", "abc"],
  ])(
    "받는 사람 목록이 %s 이면 보내지 않고 사유를 남긴다",
    async (_name, value) => {
      kit.rows.app_settings = () => (value === null ? null : { value });
      await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
      expect(send).not.toHaveBeenCalled();
      expect(logs.join("\n")).toContain("no_recipients");
    },
  );

  test.each([
    ["더는 관리자가 아니면", { id: STAFF_2, active: false }, "not_admin"],
    ["번호가 없으면", { id: STAFF_2, phone: null }, "no_phone"],
    ["번호가 빈 값이면", { id: STAFF_2, phone: "" }, "no_phone"],
    ["시간대가 없으면", { id: STAFF_2, timeZone: null }, "no_time_zone"],
    [
      "시간대가 오프셋이면",
      { id: STAFF_2, timeZone: "+09:00" },
      "no_time_zone",
    ],
  ])(
    "%s 그 직원만 건너뛰고 직원 id 와 사유를 남긴다",
    async (_name, skipped, reason) => {
      seedRecipients([{ id: STAFF_1 }, skipped]);
      await notifyConsultReceived(db, INPUT);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ profileId: STAFF_1 }),
      );
      const joined = logs.join("\n");
      expect(joined).toContain(reason);
      expect(joined).toContain(STAFF_2);
      expect(joined).not.toContain("9999");
    },
  );

  test("한 직원 발송이 던져도 다음 직원에게는 보낸다", async () => {
    seedRecipients([{ id: STAFF_1 }, { id: STAFF_2 }]);
    send.mockRejectedValueOnce(new Error("010-9999-8888"));
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
    expect(logs.join("\n")).not.toContain("9999");
  });

  test("목록을 읽다 실패해도 던지지 않는다", async () => {
    kit.rows.app_settings = () => {
      throw new Error("boom");
    };
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  test("QA 계정이 쓴 글은 보내지 않는다", async () => {
    kit.rpc.fn_is_qa_account = () => ({ data: true, error: null });
    await notifyConsultReceived(db, { ...INPUT, authorId: "u1" });
    expect(send).not.toHaveBeenCalled();
    expect(logs.join("\n")).toContain("qa_author");
  });

  test("QA 가 아닌 작성자는 보낸다", async () => {
    kit.rpc.fn_is_qa_account = () => ({ data: false, error: null });
    await notifyConsultReceived(db, { ...INPUT, authorId: "u1" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("발송이 실패하면 테이블과 id 만 로그에 남긴다", async () => {
    send.mockResolvedValue({ status: "failed", reason: "x" });
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
    const joined = logs.join("\n");
    expect(joined).toContain("qna_posts");
    expect(joined).toContain("r1");
    expect(joined).not.toContain("김상담");
    expect(joined).not.toContain("9999");
  });

  test("발송이 던져도 던지지 않는다", async () => {
    send.mockRejectedValue(new Error("김상담 010-9999-8888"));
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
    const joined = logs.join("\n");
    expect(joined).not.toContain("김상담");
    expect(joined).not.toContain("9999");
  });
});
