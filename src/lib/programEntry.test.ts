// markProgramEntry: 로그인 사용자의 이용개시 시작 로그를 POST /api/mypage/program-entry 로 남긴다. 실패해도 던지지 않는다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/http/client", () => ({ api: { post: mocks.post } }));

import { markProgramEntry } from "@/lib/programEntry";

const signedIn = (id = "u1") =>
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id } } } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("markProgramEntry", () => {
  beforeEach(() => {
    mocks.getSession.mockReset();
    mocks.post.mockReset();
    mocks.post.mockReturnValue({
      json: async () => ({ program_key: "x" }),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  test("세션이 없으면 아무것도 보내지 않는다", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });

    markProgramEntry("no-session");
    await settle();

    expect(mocks.post).not.toHaveBeenCalled();
  });

  test("program_key 를 본문에 실어 POST 한다", async () => {
    signedIn();

    markProgramEntry("target");
    await settle();

    expect(mocks.post).toHaveBeenCalledWith("mypage/program-entry", {
      json: { program_key: "target" },
    });
  });

  test("같은 사용자와 키는 한 번만 보낸다", async () => {
    signedIn();

    markProgramEntry("diagnose");
    await settle();
    markProgramEntry("diagnose");
    await settle();

    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  test("요청이 실패해도 던지지 않고 경고만 남긴다", async () => {
    signedIn("u2");
    mocks.post.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });

    expect(() => markProgramEntry("fail-key")).not.toThrow();
    await settle();

    expect(console.warn).toHaveBeenCalled();
  });
});
