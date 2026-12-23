// 학생 내 정보 탭 생년월일: 비어 있을 때 한 번만 입력하고, 저장 뒤에는 읽기 전용으로 보인다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
  post: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: false }, company: {} },
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.json((...args) => mocks.get(...args)),
    patch: mocks.json((...args) => mocks.patch(...args)),
    post: mocks.json((...args) => mocks.post(...args)),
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

const PROFILE = {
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
};

const GET_BY_PATH: Record<string, unknown> = {
  "mypage/profile": PROFILE,
  "mypage/student-parent": {
    items: [
      {
        link_id: "l1",
        link_status: "approved",
        linked_at: "2026-11-01T00:00:00Z",
        parent_name: "김학부모",
      },
    ],
  },
  "mypage/link-code": { code: "ABC234" },
  "mypage/tenant": { tenant: { name: "가온학원" } },
};

function renderTab(
  props: { isParent?: boolean; isTeacher?: boolean; entry?: string } = {},
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <MemoryRouter initialEntries={[props.entry ?? "/mypage?tab=profile"]}>
        <ProfileTab
          user={{ id: "u1", email: "a@example.com" }}
          profile={{ id: "u1", name: "김학생" }}
          isParent={props.isParent ?? false}
          isTeacher={props.isTeacher ?? false}
          enrollment={{} as never}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.patch.mockReset();
  mocks.post.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    const body = GET_BY_PATH[path];
    if (body === undefined) throw new Error(`unexpected GET ${path}`);
    return body;
  });
  mocks.patch.mockImplementation(
    async (_path: unknown, options: unknown) =>
      (options as { json: unknown }).json,
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(cleanup);

describe("ProfileTab 생년월일 입력", () => {
  it("생년월일이 비어 있는 학생에게 입력 칸과 한 번만 저장된다는 경고를 보인다", async () => {
    renderTab();

    const input = await screen.findByLabelText("생년월일", {
      selector: "input",
    });
    expect(input).not.toHaveAttribute("readonly");
    expect(input.closest("#birth-date")).not.toBeNull();
    expect(screen.getByText(/저장하면 바꿀 수 없어요/)).toBeInTheDocument();
    expect(screen.getByText(/생년월일이 없으면/)).toBeInTheDocument();
  });

  it("입력 칸의 최대 날짜는 프로필 시간대의 어제다", async () => {
    // 2026-11-30T16:00Z 는 서울 12-01 이라 UTC 날짜로 세면 하루 어긋난다.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T16:00:00Z"));
    try {
      renderTab();

      const input = await screen.findByLabelText("생년월일", {
        selector: "input",
      });
      await waitFor(() => expect(input).toHaveAttribute("max", "2026-11-30"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("입력 칸이 두 안내 문구를 aria-describedby 로 가리킨다", async () => {
    renderTab();

    const input = await screen.findByLabelText("생년월일", {
      selector: "input",
    });
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toHaveLength(2);
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      expect.stringContaining("생년월일이 없으면"),
      expect.stringContaining("저장하면 바꿀 수 없어요"),
    ]);
  });

  it("이미 생년월일이 있는 학생은 읽기 전용이다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/profile"
        ? { ...PROFILE, birth_date: "2010-03-04" }
        : GET_BY_PATH[path],
    );
    renderTab();

    const input = await screen.findByDisplayValue("2010.03.04");
    expect(input).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "생년월일 저장" }),
    ).not.toBeInTheDocument();
  });

  it("학부모는 입력 칸이 없다", async () => {
    renderTab({ isParent: true });

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/profile",
        expect.anything(),
      ),
    );
    expect(
      screen.queryByLabelText("생년월일", { selector: "input" }),
    ).not.toBeInTheDocument();
  });

  it("프로필의 회원 유형이 학생이 아니면 isParent, isTeacher 가 거짓이어도 입력 칸이 없다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/profile"
        ? { ...PROFILE, member_type: "teacher" }
        : GET_BY_PATH[path],
    );
    renderTab();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/profile",
        expect.anything(),
      ),
    );
    await screen.findByDisplayValue("김학생");
    expect(
      screen.queryByLabelText("생년월일", { selector: "input" }),
    ).not.toBeInTheDocument();
  });

  it("올바른 날짜를 저장하면 birth_date 만 보내고 읽기 전용으로 바뀐다", async () => {
    renderTab();

    fireEvent.change(
      await screen.findByLabelText("생년월일", { selector: "input" }),
      {
        target: { value: "2010-03-04" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "생년월일 저장" }));

    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith("mypage/profile", {
        json: { birth_date: "2010-03-04" },
      }),
    );
    const saved = await screen.findByDisplayValue("2010.03.04");
    expect(saved).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "생년월일 저장" }),
    ).not.toBeInTheDocument();
  });
  async function submitBirthDate(value: string) {
    fireEvent.change(
      await screen.findByLabelText("생년월일", { selector: "input" }),
      {
        target: { value },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "생년월일 저장" }));
  }

  it("오늘 이후 날짜는 서버에 보내지 않고 안내한다", async () => {
    renderTab();

    await submitBirthDate("2999-01-01");

    expect(await screen.findByText(/오늘 이전 날짜/)).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it.each([
    ["BIRTH_DATE_LOCKED", 409, /이미 저장된 생년월일/],
    ["NOT_STUDENT", 403, /학생 계정만/],
    ["VALIDATION_FAILED", 400, /오늘 이전 날짜/],
    ["BIRTH_DATE_NOT_UNDER14", 400, /만 14세 미만/],
    ["INTERNAL_ERROR", 500, /저장하지 못했어요/],
  ])(
    "서버가 %s 로 거절하면 한글 안내를 보이고 입력 칸을 남긴다",
    async (code, status, message) => {
      mocks.patch.mockRejectedValue(
        new ApiError({ status, code, detail: "x" }),
      );
      renderTab();

      await submitBirthDate("2010-03-04");

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(
        screen.getByLabelText("생년월일", { selector: "input" }),
      ).not.toHaveAttribute("readonly");
    },
  );
  it("주소의 #birth-date 로 들어오면 입력 칸으로 스크롤한다", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    renderTab({ entry: "/mypage?tab=profile#birth-date" });

    await screen.findByLabelText("생년월일", { selector: "input" });
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.contexts[0]).toHaveAttribute("id", "birth-date");
  });
});
