import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SiteLayout from "@/components/SiteLayout";

const siteState = vi.hoisted(() => ({ b2bMenu: false, premiumSite: false }));
vi.mock("@/config/site", () => ({
  get site() {
    return {
      features: {
        b2bMenu: siteState.b2bMenu,
        premiumSite: siteState.premiumSite,
      },
    };
  },
}));

// 헤더와 푸터는 각자 테스트가 있다. 여기서는 사이트별 선택만 본다.
vi.mock("@/components/Header", () => ({
  default: () => <header>winning-header</header>,
}));
vi.mock("@/components/SiteFooter", () => ({
  default: () => <footer>site-footer</footer>,
}));
vi.mock("@/components/b2b/Header", () => ({
  default: () => <header>b2b-header</header>,
}));

vi.mock("@/premium/Header", () => ({
  default: () => <header>premium-header</header>,
}));
vi.mock("@/premium/Footer", () => ({
  default: () => <footer>premium-footer</footer>,
}));

afterEach(() => {
  siteState.b2bMenu = false;
  siteState.premiumSite = false;
});

function renderLayout(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SiteLayout />
    </MemoryRouter>,
  );
}

describe("SiteLayout", () => {
  it("b2bMenu 사이트는 B2B 헤더와 공용 푸터를 쓴다", () => {
    siteState.b2bMenu = true;
    renderLayout();

    expect(screen.getByText("b2b-header")).toBeInTheDocument();
    expect(screen.getByText("site-footer")).toBeInTheDocument();
    expect(screen.queryByText("winning-header")).not.toBeInTheDocument();
  });

  it("위닝은 기존 헤더와 공용 푸터를 쓴다", () => {
    renderLayout();

    expect(screen.getByText("winning-header")).toBeInTheDocument();
    expect(screen.getByText("site-footer")).toBeInTheDocument();
    expect(screen.queryByText("b2b-header")).not.toBeInTheDocument();
  });
});

describe("SiteLayout 프리미엄(COM-017)", () => {
  beforeEach(() => {
    siteState.premiumSite = true;
  });

  it("프리미엄 헤더와 푸터를 쓴다", () => {
    renderLayout();

    expect(screen.getByText("premium-header")).toBeInTheDocument();
    expect(screen.getByText("premium-footer")).toBeInTheDocument();
    expect(screen.queryByText("site-footer")).not.toBeInTheDocument();
  });

  it.each(["/login", "/login/"])("%s 에서는 헤더와 푸터를 숨긴다", (path) => {
    renderLayout(path);

    expect(screen.queryByText("premium-header")).not.toBeInTheDocument();
    expect(screen.queryByText("premium-footer")).not.toBeInTheDocument();
  });

  it("비밀번호 찾기 화면에는 헤더가 있다", () => {
    renderLayout("/login/find-password");

    expect(screen.getByText("premium-header")).toBeInTheDocument();
  });

  it("프리미엄이 아니면 /login 에도 헤더와 푸터가 있다", () => {
    siteState.premiumSite = false;
    renderLayout("/login");

    expect(screen.getByText("winning-header")).toBeInTheDocument();
    expect(screen.getByText("site-footer")).toBeInTheDocument();
  });
});
