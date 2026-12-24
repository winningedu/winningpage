import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { site } from "@/config/site";
import Footer from "@/premium/Footer";

const state = vi.hoisted(() => ({
  signedIn: false,
  profile: undefined as
    | { member_type: string | null; role: string }
    | undefined,
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({ data: state.profile }),
}));

function renderFooter() {
  render(
    <MemoryRouter>
      <Footer />
    </MemoryRouter>,
  );
}

const inquiry = () => screen.queryByRole("link", { name: "카카오톡 문의하기" });

beforeEach(() => {
  state.signedIn = false;
  state.profile = undefined;
});

describe("프리미엄 푸터", () => {
  it("약관과 개인정보처리방침 링크가 있고 아이디 발급 문구는 없다", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "이용약관" })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(
      screen.getByRole("link", { name: "개인정보처리방침" }),
    ).toHaveAttribute("href", "/privacy");
    expect(screen.queryByText(/아이디를 발급/)).toBeNull();
  });

  it("맨 아래 문구에 사이트 이름을 쓴다", () => {
    const base = site.siteName;
    site.siteName = "위닝에듀 프리미엄";
    renderFooter();
    site.siteName = base;

    expect(
      screen.getByText("© 위닝에듀 | 위닝에듀 프리미엄"),
    ).toBeInTheDocument();
  });

  it("학부모에게만 카카오톡 문의하기를 새 창 링크로 보인다(NOTI-006)", () => {
    state.signedIn = true;
    state.profile = { member_type: "parent", role: "user" };
    renderFooter();
    expect(inquiry()).toHaveAttribute("href", "https://pf.kakao.com/_EfjwX");
    expect(inquiry()).toHaveAttribute("target", "_blank");
    expect(inquiry()).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each([
    ["학생", "student", "user"],
    ["컨설턴트", "teacher", "user"],
    ["본사 관리자", null, "admin"],
  ])("%s 에게는 문의 단추가 없다", (_n, member_type, role) => {
    state.signedIn = true;
    state.profile = { member_type, role };
    renderFooter();
    expect(inquiry()).toBeNull();
  });

  it("로그인 전에는 문의 단추가 없다", () => {
    renderFooter();
    expect(inquiry()).toBeNull();
  });
});
