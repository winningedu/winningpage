import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    }),
  get: vi.fn(),
  patch: vi.fn(),
  stored: { time_zone: "Asia/Seoul" },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.json((...args) => mocks.get(...args)),
    patch: mocks.json((...args) => mocks.patch(...args)),
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import ProfileTab from "@/components/mypage/ProfileTab";
import { ApiError } from "@/lib/http/client";

const enrollment = {} as never;

function renderTab() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <ProfileTab
          user={{ id: "u1", email: "a@example.com" } as never}
          profile={{ id: "u1", name: "김학부모" }}
          isParent
          isTeacher={false}
          enrollment={enrollment}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.patch.mockReset();
  mocks.stored.time_zone = "America/New_York";
  mocks.get.mockImplementation(async () => ({
    ...{
      id: "u1",
      name: "김학생",
      email: "a@example.com",
      phone: "01012345678",
      guardian_phone: null,
      region: null,
      school_type: "고등학교",
      school_name: "가나고",
      member_type: "student",
      role: "user",
      birth_date: null,
      gender: null,
      time_zone: "Asia/Seoul",
      marketing_agreed: true,
      ads_agreed: false,
    },
    member_type: "parent",
    ...mocks.stored,
  }));
  mocks.patch.mockImplementation(
    async (_path: unknown, options: unknown) =>
      (options as { json: unknown }).json,
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(cleanup);

describe("ProfileTab 시간대", () => {
  // 근거 docs/현황/2026-12-03-전수조사.md "결제 때 시간대 저장": 결제 때 기기의 값으로 덮어쓰므로 시간대 칸 안내 문구를 바꾼다.
  it("안내 문구는 결제할 때 이 기기의 시간대로 바뀐다고 알린다", async () => {
    renderTab();

    expect(
      await screen.findByText(
        "결제할 때 이 기기의 시간대로 바뀝니다. 날짜 경계는 이 시간대로 셉니다.",
      ),
    ).toBeInTheDocument();
  });

  it("저장된 시간대가 미리 선택돼 있다", async () => {
    renderTab();

    const select = await screen.findByRole("combobox", { name: "시간대" });
    await vi.waitFor(() => expect(select).toHaveValue("America/New_York"));
    expect(mocks.get.mock.calls.map((call) => call[0])).toContain(
      "mypage/profile",
    );
  });

  it("시간대를 고르고 저장하면 PATCH /api/mypage/profile 로 time_zone 을 보낸다", async () => {
    renderTab();

    const select = await screen.findByRole("combobox", { name: "시간대" });
    fireEvent.change(select, { target: { value: "Europe/Paris" } });
    fireEvent.click(screen.getByRole("button", { name: "시간대 저장" }));

    await vi.waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith("mypage/profile", {
        json: { time_zone: "Europe/Paris" },
      }),
    );
  });

  it("모바일에서는 시간대 선택과 저장 버튼을 세로로 쌓고 sm 부터 한 줄로 둔다", async () => {
    renderTab();

    const select = await screen.findByRole("combobox", { name: "시간대" });
    const group = screen.getByRole("group", { name: "시간대" });
    expect(group).toHaveClass("flex-col", "sm:flex-row");
    expect(select.parentElement).toHaveClass("min-w-0", "flex-1");
    expect(screen.getByRole("button", { name: "시간대 저장" })).toHaveClass(
      "w-full",
      "sm:w-auto",
    );
  });

  it("서버가 거부하면 오류 문구를 보인다", async () => {
    mocks.patch.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderTab();

    const select = await screen.findByRole("combobox", { name: "시간대" });
    fireEvent.change(select, { target: { value: "Europe/Paris" } });
    fireEvent.click(screen.getByRole("button", { name: "시간대 저장" }));

    expect(await screen.findByText(/저장에 실패했습니다/)).toBeInTheDocument();
  });
});
