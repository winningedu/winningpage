// 카카오 연결, 해제 알림톡 발송(결정 18). 일시는 회원 시간대로 쓰고, 시간대나 번호가 없으면 보내지 않는다. 실패해도 던지지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("../../messaging/alimtalkSend.js", () => ({ sendAndLog: send }));

import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../console/consoleTestKit.js";
import { formatNoticeTime, notifyKakaoLink } from "./notify.js";

const AT = new Date("2026-12-01T06:05:00Z");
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

describe("formatNoticeTime", () => {
  test("회원 시간대의 2026년 12월 1일 오후 3:05 형식", () => {
    expect(formatNoticeTime(AT, "Asia/Seoul")).toBe(
      "2026년 12월 1일 오후 3:05",
    );
    expect(formatNoticeTime(AT, "America/New_York")).toBe(
      "2026년 12월 1일 오전 1:05",
    );
  });
});

describe("notifyKakaoLink", () => {
  test("회원 번호로 회원 시간대 일시를 채워 보낸다", async () => {
    await notifyKakaoLink(db, "u1", "kakaoLinked", AT);

    expect(send).toHaveBeenCalledWith({
      supabaseAdmin: db,
      templateKey: "kakaoLinked",
      phone: "010-1234-5678",
      profileId: "u1",
      variables: { 고객명: "김하늘", 일시: "2026년 12월 1일 오후 3:05" },
      dedupeKey: "kakaoLinked:u1:2026-12-01T06:05:00.000Z",
    });
  });

  test("해제 알림도 같은 방식이다", async () => {
    await notifyKakaoLink(db, "u1", "kakaoUnlinked", AT);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ templateKey: "kakaoUnlinked" }),
    );
  });

  test.each([
    ["시간대 없음", null],
    ["오프셋 시간대", "+09:00"],
  ])("%s 이면 기본 시간대로 채우지 않고 보내지 않는다", async (_name, zone) => {
    kit.rows.profiles = () => ({
      name: "김하늘",
      phone: "01012345678",
      time_zone: zone,
    });
    await notifyKakaoLink(db, "u1", "kakaoLinked", AT);
    expect(send).not.toHaveBeenCalled();
    expect(logs.join("\n")).toContain("u1");
  });

  test("번호가 없으면 보내지 않고 로그만 남긴다", async () => {
    kit.rows.profiles = () => ({
      name: "김하늘",
      phone: null,
      time_zone: "Asia/Seoul",
    });
    await notifyKakaoLink(db, "u1", "kakaoLinked", AT);
    expect(send).not.toHaveBeenCalled();
    expect(logs.join("\n")).toContain("no_phone");
  });

  test("프로필이 없으면 보내지 않는다", async () => {
    await notifyKakaoLink(db, "u2", "kakaoLinked", AT);
    expect(send).not.toHaveBeenCalled();
  });

  test("발송 실패(템플릿 코드 없음 등)는 던지지 않고 로그에 이름과 번호를 남기지 않는다", async () => {
    send.mockResolvedValue({
      status: "failed",
      reason: "ALIGO_TPL_KAKAO_LINKED 없음",
    });
    await expect(
      notifyKakaoLink(db, "u1", "kakaoLinked", AT),
    ).resolves.toBeUndefined();
    send.mockRejectedValue(new Error("boom"));
    await expect(
      notifyKakaoLink(db, "u1", "kakaoLinked", AT),
    ).resolves.toBeUndefined();
    const joined = logs.join("\n");
    expect(joined).toContain("u1");
    expect(joined).not.toContain("김하늘");
    expect(joined).not.toContain("010");
  });
});
