// 온라인문의 답변 알림톡 발송. 번호나 시간대가 없으면 보내지 않고, 어떤 경우에도 던지지 않으며 로그에 이름, 번호, 제목을 남기지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/messaging/alimtalkSend.js", () => ({ sendAndLog: send }));

import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import { notifyQnaAnswered } from "#api/_lib/qna/notify.js";

const INPUT = {
  postId: "p1",
  authorId: "u1",
  title: "수강 문의",
  answeredAt: "2026-12-01T06:05:00.000Z",
};
let kit: KitState;
let db: SupabaseClient;
let logs: string[];

beforeEach(() => {
  kit = createKitState();
  db = createFakeAdmin(kit) as unknown as SupabaseClient;
  kit.rows.profiles = (f) =>
    f.id === "u1"
      ? { name: "김하늘", phone: "010-1234-5678", time_zone: "Asia/Seoul" }
      : null;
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
  vi.restoreAllMocks();
});

describe("notifyQnaAnswered", () => {
  test("작성자 번호로 회원 시간대 답변 일시를 채워 보내고 sent 를 돌려준다", async () => {
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("sent");

    expect(send).toHaveBeenCalledWith({
      supabaseAdmin: db,
      templateKey: "qnaAnswered",
      phone: "010-1234-5678",
      profileId: "u1",
      variables: {
        고객명: "김하늘",
        문의제목: "수강 문의",
        답변일시: "2026년 12월 1일 오후 3:05",
      },
      dedupeKey: "qnaAnswered:p1",
    });
  });

  test("작성자가 없으면 no_profile 이고 보내지 않는다", async () => {
    await expect(
      notifyQnaAnswered(db, { ...INPUT, authorId: null }),
    ).resolves.toBe("no_profile");
    expect(send).not.toHaveBeenCalled();
    expect(logs.join("\n")).toContain("no_profile");
    expect(logs.join("\n")).toContain("p1");
  });

  test("프로필이 없거나 이름이 비면 no_profile", async () => {
    await expect(
      notifyQnaAnswered(db, { ...INPUT, authorId: "u2" }),
    ).resolves.toBe("no_profile");
    kit.rows.profiles = () => ({
      name: "",
      phone: "01012345678",
      time_zone: "Asia/Seoul",
    });
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("no_profile");
    expect(send).not.toHaveBeenCalled();
  });

  test("프로필 조회가 던져도 던지지 않고 failed", async () => {
    kit.rows.profiles = () => {
      throw new Error("db down");
    };
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("failed");
  });

  test.each([
    ["시간대 없음", null],
    ["오프셋 시간대", "+09:00"],
  ])("%s 이면 no_time_zone 이고 보내지 않는다", async (_name, zone) => {
    kit.rows.profiles = () => ({
      name: "김하늘",
      phone: "01012345678",
      time_zone: zone,
    });
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("no_time_zone");
    expect(send).not.toHaveBeenCalled();
  });

  test("번호가 없으면 no_phone 이고 보내지 않는다", async () => {
    kit.rows.profiles = () => ({
      name: "김하늘",
      phone: null,
      time_zone: "Asia/Seoul",
    });
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("no_phone");
    expect(send).not.toHaveBeenCalled();
  });

  test("발송이 번호 없음으로 건너뛰면 no_phone", async () => {
    send.mockResolvedValue({ status: "skipped", reason: "no_phone" });
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("no_phone");
  });

  test.each([
    ["실패", { status: "failed", reason: "ALIGO_TPL_QNA_ANSWERED 없음" }],
    ["중복", { status: "skipped", reason: "duplicate" }],
  ])("발송 %s 는 failed 이다", async (_name, outcome) => {
    send.mockResolvedValue(outcome);
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("failed");
    expect(logs.join("\n")).toContain("p1");
  });

  test("발송이 던져도 던지지 않고 failed, 로그에 이름, 번호, 제목을 남기지 않는다", async () => {
    send.mockRejectedValue(new Error("김하늘 010-1234-5678 수강 문의"));
    await expect(notifyQnaAnswered(db, INPUT)).resolves.toBe("failed");
    const joined = logs.join("\n");
    expect(joined).toContain("p1");
    expect(joined).not.toContain("김하늘");
    expect(joined).not.toContain("010");
    expect(joined).not.toContain("수강 문의");
  });
});
