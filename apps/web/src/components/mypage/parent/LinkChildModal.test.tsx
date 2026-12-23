import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LinkChildModal from "@/components/mypage/parent/LinkChildModal";

// 학생 화면(ProfileTab)과 같은 스위치: 사이트로 고른다. 스쿨멘토는
// "학생 고유코드", 위닝에듀는 "연결코드"로 부른다.

const { siteMock, mocks } = vi.hoisted(() => ({
  siteMock: {
    key: "winning",
    get linkCodeName() {
      return this.key === "schoolmentor" ? "학생 고유코드" : "연결코드";
    },
    features: { studentEnrollment: true },
  },
  mocks: { post: vi.fn() },
}));

vi.mock("@/config/site", () => ({ site: siteMock }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";

function renderModal() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <LinkChildModal open onClose={() => {}} />
    </QueryClientProvider>,
  );
}

function fillCode() {
  for (let i = 0; i < 6; i += 1) {
    fireEvent.change(screen.getByLabelText(new RegExp(`${i + 1}번째 자리`)), {
      target: { value: "A" },
    });
  }
}

function failWith(code: string) {
  mocks.post.mockRejectedValue(
    new ApiError({ status: 404, code, detail: "서버 문구" }),
  );
}

function submit() {
  fillCode();
  fireEvent.click(screen.getByRole("button", { name: "연결하기" }));
}

describe("LinkChildModal 코드 명칭", () => {
  beforeEach(() => {
    mocks.post.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("스쿨멘토는 학생 고유코드로 안내한다", async () => {
    siteMock.key = "schoolmentor";
    renderModal();

    expect(screen.getByText("학생 고유코드를 입력해주세요")).toBeVisible();
    expect(screen.getByLabelText("학생 고유코드 1번째 자리")).toBeVisible();

    failWith("link_code_not_found");
    submit();
    expect(
      await screen.findByText(/일치하는 학생 고유코드가 없습니다/),
    ).toBeVisible();
    expect(document.body.textContent).not.toContain("연결코드");
  });

  it("위닝에듀는 연결코드로 안내한다", async () => {
    siteMock.key = "winning";
    renderModal();

    expect(screen.getByText("연결코드를 입력해주세요")).toBeVisible();
    expect(screen.getByLabelText("연결코드 1번째 자리")).toBeVisible();

    failWith("link_code_not_found");
    submit();
    expect(
      await screen.findByText(/일치하는 연결코드가 없습니다/),
    ).toBeVisible();
  });
});

describe("LinkChildModal 요청", () => {
  beforeEach(() => {
    siteMock.key = "winning";
    mocks.post.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("코드를 /api/mypage/parent-link 로 보내고 완료 단계에 학생 이름을 보여준다", async () => {
    mocks.post.mockResolvedValue({
      link_id: "l1",
      status: "approved",
      student_name: "김자녀",
    });
    renderModal();

    submit();

    expect(
      await screen.findByText("김자녀 학생과 연결이 완료됐어요."),
    ).toBeVisible();
    expect(mocks.post).toHaveBeenCalledWith("mypage/parent-link", {
      json: { code: "AAAAAA" },
    });
  });

  it.each([
    ["not_a_parent", "학부모 회원만 자녀를 연결할 수 있습니다."],
    ["cannot_link_self", "본인 계정은 자녀로 연결할 수 없습니다."],
    ["student_already_linked", "이미 다른 학부모와 연결된 학생입니다."],
    ["link_already_requested", "이미 연결을 요청한 학생입니다."],
    ["QA_ACCOUNT_RESTRICTED", "QA 계정이라 이 기능은 작동하지 않아요."],
    ["INTERNAL_ERROR", "연결 요청에 실패했습니다. 잠시 후 다시 시도해 주세요."],
  ])("사유 %s 는 정해진 문구로 보여준다", async (code, text) => {
    failWith(code);
    renderModal();

    submit();

    expect(await screen.findByText(text)).toBeVisible();
  });

  it("요청하는 동안 연결하기 버튼이 막힌다", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    renderModal();

    submit();

    expect(
      await screen.findByRole("button", { name: "연결 중..." }),
    ).toBeDisabled();
  });
});
