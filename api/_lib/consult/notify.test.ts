// 새 문의 접수 담당자 알림톡. 담당자 번호나 시간대가 없으면 보내지 않고, 어떤 경우에도 던지지 않으며 로그에 번호를 남기지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("../messaging/alimtalkSend.js", () => ({ sendAndLog: send }));

import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../console/consoleTestKit.js";
import { notifyConsultReceived } from "./notify.js";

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

beforeEach(() => {
  kit = createKitState();
  db = createFakeAdmin(kit) as unknown as SupabaseClient;
  vi.stubEnv("SITE", "winning");
  vi.stubEnv("CONSULT_STAFF_PHONE", "010-9999-8888");
  vi.stubEnv("CONSULT_STAFF_TIME_ZONE", "Asia/Seoul");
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
  test("담당자 번호로 담당자 시간대 접수 일시를 채워 보낸다", async () => {
    await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();

    expect(send).toHaveBeenCalledWith({
      supabaseAdmin: db,
      templateKey: "consultReceived",
      phone: "010-9999-8888",
      profileId: null,
      variables: {
        접수경로: "온라인문의 도입 문의",
        신청자명: "김상담",
        접수일시: "2026년 12월 1일 오후 3:05",
      },
      dedupeKey: "consultReceived:qna_posts:r1",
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
        dedupeKey: "consultReceived:premium_consult_requests:r1",
      }),
    );
  });

  test.each([
    ["없음", undefined],
    ["빈 값", ""],
  ])(
    "담당자 번호가 %s 이면 보내지 않고 로그에 번호를 남기지 않는다",
    async (_name, phone) => {
      vi.stubEnv("CONSULT_STAFF_PHONE", phone);
      await expect(notifyConsultReceived(db, INPUT)).resolves.toBeUndefined();
      expect(send).not.toHaveBeenCalled();
      expect(logs.join("\n")).toContain("no_staff_phone");
    },
  );

  test.each([
    ["없음", undefined],
    ["오프셋", "+09:00"],
  ])(
    "담당자 시간대가 %s 이면 기본 시간대로 채우지 않고 보내지 않는다",
    async (_name, zone) => {
      vi.stubEnv("CONSULT_STAFF_TIME_ZONE", zone);
      await notifyConsultReceived(db, INPUT);
      expect(send).not.toHaveBeenCalled();
      expect(logs.join("\n")).toContain("no_staff_time_zone");
    },
  );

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
