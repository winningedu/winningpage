// 회사소개 페이지의 프리미엄 노출 게이트 - 프리미엄을 숨기는 사이트(스쿨멘토)는
// 히어로 프리미엄 카드와 입시 컨설팅(프리미엄) 사업영역 카드를 렌더하지 않는다.
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";

const siteState = vi.hoisted(() => ({
  premium: true,
  callmentor: true,
  hidden: [] as string[],
}));
vi.mock("@/config/site", () => ({
  site: {
    company: {},
    news: {
      companyTitle: "회사소식",
      companyEmpty: "등록된 회사소식이 없습니다.",
    },
    features: {
      companyLocation: true,
      get premium() {
        return siteState.premium;
      },
      get callmentor() {
        return siteState.callmentor;
      },
      get hiddenPrograms() {
        return siteState.hidden;
      },
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/http/client")>();
  return {
    ...original,
    api: {
      get: (path: string) => ({
        json: async () => {
          if (path === "site/page-content") {
            throw new original.ApiError({
              status: 404,
              code: "NOT_FOUND",
              detail: "페이지를 찾을 수 없습니다.",
            });
          }
          return { items: [] };
        },
      }),
    },
  };
});

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const { default: CompanyNews } = await import("@/pages/CompanyNews");

function renderPage() {
  return render(
    <QueryTestProvider>
      <MemoryRouter>
        <CompanyNews />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

describe("CompanyNews - 프리미엄 노출(winning)", () => {
  test("프리미엄 히어로 카드와 입시 컨설팅 사업영역 카드를 렌더한다", () => {
    siteState.premium = true;
    renderPage();

    const premiumCard = screen.getByText("프리미엄").closest("a");
    expect(premiumCard?.getAttribute("href")).toBe(
      "/page/premium/admission-consulting/a",
    );
    expect(screen.getByText("입시 컨설팅 서비스")).toBeInTheDocument();
  });
});

describe("CompanyNews - 프리미엄 숨김(schoolmentor)", () => {
  test("프리미엄 히어로 카드와 입시 컨설팅 사업영역 카드를 렌더하지 않는다", () => {
    siteState.premium = false;
    const { container } = renderPage();

    expect(screen.queryByText("프리미엄")).not.toBeInTheDocument();
    expect(screen.queryByText("입시 컨설팅 서비스")).not.toBeInTheDocument();
    expect(container.querySelector('a[href^="/page/premium"]')).toBeNull();
    expect(screen.getByText("성장설계")).toBeInTheDocument();
  });

  test("CEC 카드는 있고 해외명문대 진학컨설팅 링크는 없다", () => {
    siteState.premium = false;
    renderPage();

    expect(screen.getByText("CEC Academy")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /CEC Academy 런던센터/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /해외명문대 진학컨설팅/ }),
    ).not.toBeInTheDocument();
  });
});

describe("CompanyNews - 숨김 프로그램", () => {
  const PLATFORM_DESC =
    "학습진단, 목표관리, 수행평가, 성장설계, 콜멘토, 자기평가, 심화탐구";

  test("숨김 목록이 비어 있으면 히어로 카드와 학습 플랫폼 설명이 그대로다", () => {
    siteState.premium = true;
    siteState.hidden = [];
    renderPage();

    expect(screen.getByText("성장설계")).toBeInTheDocument();
    expect(screen.getByText("자기평가")).toBeInTheDocument();
    expect(screen.getByText("심화탐구")).toBeInTheDocument();
    expect(screen.getByText(PLATFORM_DESC)).toBeInTheDocument();
  });

  test("성장설계를 숨기면 히어로 카드와 학습 플랫폼 설명에서 빠진다", () => {
    siteState.premium = true;
    siteState.hidden = ["growth"];
    const { container } = renderPage();

    expect(container.querySelector('a[href="/services/growth"]')).toBeNull();
    expect(screen.queryByText(PLATFORM_DESC)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "학습진단, 목표관리, 수행평가, 콜멘토, 자기평가, 심화탐구",
      ),
    ).toBeInTheDocument();
    siteState.hidden = [];
  });
});

describe("CompanyNews - 콜멘토 히어로 카드", () => {
  test("콜멘토를 닫는 사이트(callmentor=false)는 콜멘토 카드를 렌더하지 않는다", () => {
    siteState.callmentor = false;
    const { container } = renderPage();
    siteState.callmentor = true;

    expect(
      container.querySelector('a[href="/services/callmentor"]'),
    ).toBeNull();
    expect(
      container.querySelector('a[href="/services/growth"]'),
    ).not.toBeNull();
  });

  test("콜멘토를 여는 사이트(callmentor=true)는 콜멘토 카드를 렌더한다", () => {
    siteState.callmentor = true;
    const { container } = renderPage();

    expect(
      container.querySelector('a[href="/services/callmentor"]'),
    ).not.toBeNull();
  });
});
