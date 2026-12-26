// @vitest-environment jsdom
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "@/lib/http/client";
import {
  leaveStudentEntry,
  startStudentEntry,
  verifyStudentEntry,
} from "@/lib/premium-entry/actions";
import {
  ENTRY_A,
  ENTRY_B,
  json,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import {
  currentEntry,
  releaseRequests,
  saveEntry,
} from "@/lib/premium-entry/state";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));

const START = {
  studentId: "3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a",
  service: "심화탐구",
} as const;

let location: ReturnType<typeof stubLocation>;

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  location = stubLocation();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("startStudentEntry", () => {
  test("학생 바꾸기는 앞 연동값을 비우고 새 진입으로 서비스 화면을 새로 연다", async () => {
    stubFetch(() => json(ENTRY_B));
    saveEntry(ENTRY_A);
    sessionStorage.setItem("growth:handoff", "{}");

    await startStudentEntry(START);

    expect(currentEntry()).toEqual(ENTRY_B);
    expect(sessionStorage.getItem("growth:handoff")).toBeNull();
    expect(location.replace).toHaveBeenCalledWith("/app/inquiry");
    // 앞 화면에 남은 저장은 새 학생의 헤더로도 나가지 않는다.
    await expect(
      api.post("inquiry/submission", { json: {} }),
    ).rejects.toThrow();
  });

  test("진입을 저장할 수 없으면 실패로 알리고 화면에 남는다", async () => {
    stubFetch(() => json(ENTRY_B));
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

    await expect(startStudentEntry(START)).rejects.toThrow("blocked");
    setItem.mockRestore();

    expect(location.replace).not.toHaveBeenCalled();
    expect(currentEntry()).toBeNull();
  });

  test("시작이 실패하면 화면에 남아 앞 상태로 계속 요청한다", async () => {
    const fetchSpy = stubFetch((request) =>
      request.url.endsWith("/start") ? json({}, 500) : json({}),
    );
    saveEntry(ENTRY_A);

    await expect(startStudentEntry(START)).rejects.toThrow();
    await api.get("inquiry/reports");

    expect(location.replace).not.toHaveBeenCalled();
    expect(fetchSpy.mock.calls[1]?.[0].headers.get(PREMIUM_ENTRY_HEADER)).toBe(
      ENTRY_A.sessionId,
    );
  });
});

test("시작이나 나가기의 답을 기다리는 동안에도 저장은 나가지 않는다", async () => {
  for (const act of [() => startStudentEntry(START), leaveStudentEntry]) {
    releaseRequests();
    let late: Promise<unknown> = Promise.resolve();
    const fetchSpy = stubFetch((request) => {
      if (!request.url.includes("/console/entry/")) return json({});
      late = api.post("inquiry/submission", { json: {} }).then(
        () => "sent",
        () => "blocked",
      );
      return json(
        request.url.endsWith("/end") ? { ended: true } : { ...ENTRY_B },
      );
    });
    saveEntry(ENTRY_A);

    await act();

    expect(await late).toBe("blocked");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  }
});

describe("leaveStudentEntry", () => {
  test.each([200, 500])(
    "종료 응답이 %s 여도 상태를 비우고 학생 목록으로 간다",
    async (status) => {
      stubFetch(() => json({ ended: true }, status));
      saveEntry(ENTRY_A);
      sessionStorage.setItem("growth:handoff", "{}");

      await leaveStudentEntry();

      expect(currentEntry()).toBeNull();
      expect(sessionStorage.getItem("growth:handoff")).toBeNull();
      expect(location.replace).toHaveBeenCalledWith("/teacher/students");
      await expect(api.get("mypage/header-profile")).rejects.toThrow();
    },
  );
});

describe("verifyStudentEntry", () => {
  test("서버의 진입이 그대로면 이어 간다", async () => {
    stubFetch(() => json({ entry: ENTRY_A }));
    saveEntry(ENTRY_A);

    await verifyStudentEntry();

    expect(currentEntry()).toEqual(ENTRY_A);
    expect(location.replace).not.toHaveBeenCalled();
  });

  test.each([null, ENTRY_B])(
    "서버의 진입이 없거나 다른 세션이면 끝낸다 (%#)",
    async (entry) => {
      stubFetch(() => json({ entry }));
      saveEntry(ENTRY_A);

      await verifyStudentEntry();

      expect(currentEntry()).toBeNull();
      expect(location.replace).toHaveBeenCalledWith("/teacher/students");
    },
  );

  test("진입 중이 아니면 묻지 않는다", async () => {
    const fetchSpy = stubFetch();

    await verifyStudentEntry();

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
