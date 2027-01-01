// 학생 내 정보 탭: 프로필, 학부모 연결, 연결코드, 소속을 /api/mypage/* 로 읽고 저장한다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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
  site: {
    key: "winning",
    get linkCodeName() {
      return this.key === "schoolmentor" ? "학생 고유코드" : "연결코드";
    },
    get ownLinkCodeLabel() {
      return this.key === "schoolmentor" ? "학생 고유코드" : "내 연결코드";
    },
    features: { studentEnrollment: false },
    company: {},
  },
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
import { site } from "@/config/site";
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

function renderTab({
  isParent = false,
  enrollment = {},
  email = "a@example.com",
} = {}) {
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
      <MemoryRouter>
        <ProfileTab
          user={{ id: "u1", email }}
          profile={{ id: "u1", name: "김학생" }}
          isParent={isParent}
          isTeacher={false}
          enrollment={enrollment as never}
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

describe("ProfileTab 학생", () => {
  it("연결된 학부모, 연결코드, 소속, 학교를 서버에서 읽어 보여준다", async () => {
    renderTab();

    expect(await screen.findByText("김학부모")).toBeInTheDocument();
    expect(screen.getByText("연결됨")).toBeInTheDocument();
    expect(await screen.findByText("ABC234")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("가온학원")).toBeInTheDocument();
    expect(screen.getByText(/가나고/)).toBeInTheDocument();
  });

  it("좁은 화면에서 한글 라벨이 글자 중간에서 끊기지 않게 break-keep 을 쓴다", async () => {
    renderTab();

    expect(await screen.findByText("김학부모")).toHaveClass("break-keep");
    expect(screen.getByText("연결됨")).toHaveClass("break-keep");
    for (const label of screen.getAllByRole("switch")) {
      expect(label.parentElement?.querySelector("p")).toHaveClass("break-keep");
    }
  });

  it("학부모 연결이 없으면 안내 문구다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/student-parent" ? { items: [] } : GET_BY_PATH[path],
    );
    renderTab();

    expect(
      await screen.findByText("연결된 학부모가 없어요."),
    ).toBeInTheDocument();
  });

  it("소속이 없으면 입력 버튼이 있다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/tenant" ? { tenant: null } : GET_BY_PATH[path],
    );
    renderTab();

    expect(
      await screen.findByRole("button", { name: "입력" }),
    ).toBeInTheDocument();
  });

  it("수신 동의 토글은 바뀐 칸만 PATCH 로 보낸다", async () => {
    renderTab();

    const toggle = await screen.findByRole("switch", {
      name: "광고성 정보 수신 동의",
    });
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith("mypage/profile", {
        json: { ads_agreed: true },
      }),
    );
  });

  it("저장이 실패하면 토글을 되돌리고 오류 문구를 보인다", async () => {
    mocks.patch.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderTab();

    const toggle = await screen.findByRole("switch", {
      name: "광고성 정보 수신 동의",
    });
    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/profile",
        expect.anything(),
      ),
    );
    fireEvent.click(toggle);

    expect(await screen.findByText(/저장에 실패했어요/)).toBeInTheDocument();
    await waitFor(() =>
      expect(toggle).toHaveAttribute("aria-checked", "false"),
    );
  });

  it("학교를 바꾸면 학교 칸만 PATCH 로 보낸다", async () => {
    renderTab();

    await screen.findByText(/가나고/);
    const schoolGroup = screen.getByRole("group", { name: /학교/ });
    fireEvent.click(within(schoolGroup).getByRole("button", { name: "변경" }));
    fireEvent.change(screen.getByPlaceholderText("학교명 입력"), {
      target: { value: "다라고" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith("mypage/profile", {
        json: { school_type: "고등학교", school_name: "다라고" },
      }),
    );
  });

  it("연결코드를 재발급하면 새 코드를 보여주고 요청하는 동안 버튼이 막힌다", async () => {
    mocks.post.mockResolvedValue({ code: "NEW234" });
    renderTab();

    await screen.findByText("ABC234");
    fireEvent.click(screen.getByRole("button", { name: /재발급/ }));

    expect(await screen.findByText("NEW234")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("mypage/link-code");
  });

  it("재발급이 실패하면 안내 문구를 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 403, code: "not_a_student", detail: "x" }),
    );
    renderTab();

    await screen.findByText("ABC234");
    fireEvent.click(screen.getByRole("button", { name: /재발급/ }));

    expect(
      await screen.findByText(
        /재발급에 실패했어요. 잠시 후 다시 시도해 주세요./,
      ),
    ).toBeInTheDocument();
  });
});

describe("ProfileTab 학부모", () => {
  it("소속이 없으면 소속코드를 입력해 저장한다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/tenant" ? { tenant: null } : GET_BY_PATH[path],
    );
    mocks.post.mockResolvedValue({ name: "가온학원" });
    renderTab({ isParent: true });

    fireEvent.click(await screen.findByRole("button", { name: "입력" }));
    fireEvent.change(screen.getByPlaceholderText(/8자리 소속코드/), {
      target: { value: "ABCD2345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByDisplayValue("가온학원")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("mypage/tenant", {
      json: { code: "ABCD2345" },
    });
  });

  it("소속이 있으면 읽기 전용이고 기타 소속 이동은 없다", async () => {
    site.features.studentEnrollment = true;
    renderTab({ isParent: true, enrollment: { data: { isCatchAll: true } } });

    expect(await screen.findByDisplayValue("가온학원")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /소속코드 입력|입력/ }),
    ).not.toBeInTheDocument();
    site.features.studentEnrollment = false;
  });
});

describe("ProfileTab 코드 라벨", () => {
  it.each([
    ["winning", "내 연결코드"],
    ["schoolmentor", "학생 고유코드"],
  ])("%s 는 '%s' 로 보인다", async (key, label) => {
    site.key = key as typeof site.key;
    renderTab();

    expect(await screen.findByText(label)).toBeInTheDocument();
    site.key = "winning";
  });
});

describe("ProfileTab 발급 계정", () => {
  const SYNTHETIC = "wp27abcd@teacher.schoolmentor.kr";

  function mockIssuedProfile() {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/profile"
        ? { ...PROFILE, email: null, username: "wp27ABCD" }
        : GET_BY_PATH[path],
    );
  }

  it.each([
    ["학생", false],
    ["학부모", true],
  ])(
    "%s은 이메일 칸 대신 아이디를 보이고 이메일 변경 버튼이 없다",
    async (_name, isParent) => {
      mockIssuedProfile();
      renderTab({ isParent, email: SYNTHETIC });

      await waitFor(() =>
        expect(screen.getByLabelText("아이디")).toHaveValue("wp27ABCD"),
      );
      expect(screen.getByLabelText("아이디")).toHaveAttribute("readonly");
      expect(screen.queryByLabelText("이메일")).not.toBeInTheDocument();
      expect(screen.queryByDisplayValue(SYNTHETIC)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("group", { name: "이메일" }),
      ).not.toBeInTheDocument();
      // 남는 변경 버튼은 휴대폰, 비밀번호(학생은 학교도)다.
      expect(screen.getAllByRole("button", { name: "변경" })).toHaveLength(
        isParent ? 2 : 3,
      );
    },
  );

  it("아이디를 받지 못하면 빈 아이디 칸도 이메일 칸도 그리지 않는다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "mypage/profile"
        ? { ...PROFILE, email: null }
        : GET_BY_PATH[path],
    );
    renderTab({ email: SYNTHETIC });

    await screen.findByText("김학부모");
    await screen.findByText(/가나고/);
    expect(screen.queryByLabelText("아이디")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("이메일")).not.toBeInTheDocument();
  });

  it("일반 회원은 이메일과 변경 버튼이 그대로다", async () => {
    renderTab();

    await screen.findByText("김학부모");
    expect(screen.getByLabelText("이메일")).toHaveValue("a@example.com");
    expect(screen.queryByLabelText("아이디")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "변경" })).toHaveLength(4);
  });
});
