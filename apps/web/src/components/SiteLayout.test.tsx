import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import SiteLayout from "@/components/SiteLayout";

const siteState = vi.hoisted(() => ({ b2bMenu: false }));
vi.mock("@/config/site", () => ({
  get site() {
    return { features: { b2bMenu: siteState.b2bMenu } };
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

afterEach(() => {
  siteState.b2bMenu = false;
});

function renderLayout() {
  return render(
    <MemoryRouter>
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
