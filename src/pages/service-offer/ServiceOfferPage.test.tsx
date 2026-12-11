// 스쿨멘토 이용신청 > 서비스제공. 고객사가 준 정적 화면을 그대로 옮긴 안내 페이지다.
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USAGE_GUIDE_PATH } from "@/components/premium/premiumRoutesPaths";
import type { ServiceGroup } from "@/lib/products";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  services: [] as ServiceGroup[],
  matchedIds: [] as string[],
  matchedHook: vi.fn(),
  loading: false,
  error: null as Error | null,
}));

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/lib/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/products")>()),
  useProducts: () => ({
    services: mocks.services,
    loading: mocks.loading,
    error: mocks.error,
  }),
  useMatchedTenantIds: (...args: unknown[]) => {
    mocks.matchedHook(...args);
    return { ids: mocks.matchedIds, loaded: true };
  },
}));

import ServiceOfferPage from "@/pages/service-offer/ServiceOfferPage";

function group(products: Partial<ServiceGroup["products"][number]>[]) {
  return {
    key: "package",
    name: "패키지",
    desc: "",
    order: 1,
    products: products.map((p, i) => ({
      id: `p${i}`,
      name: `상품${i}`,
      listPrice: 0,
      price: 0,
      badge: null,
      recommended: false,
      isOrderable: true,
      tenantId: null,
      saleEndsAt: null,
      ...p,
    })),
  } as ServiceGroup;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.services = [];
  mocks.matchedIds = [];
  mocks.loading = false;
  mocks.error = null;
});

function renderPage() {
  return render(
    <MemoryRouter>
      <ServiceOfferPage />
    </MemoryRouter>,
  );
}

describe("ServiceOfferPage", () => {
  it("다섯 구역의 제목과 이용권 카드를 그린다", () => {
    renderPage();

    const headings = [
      "우리 교육기관에 맞는 서비스를 선택해주세요",
      "스쿨멘토 서비스 이용권",
      "학교와 교육기관이 선택하는 이유, 스쿨멘토!",
      "스쿨멘토는 학생 정보를 안전하게 관리합니다",
      "선생님의 업무를 도와주는 맞춤 학습관리, 원스톱 프로세스로 신청하세요!",
      "도입 상담 문의",
    ];
    // <br> 줄바꿈은 접근 가능한 이름에서 공백이 되지 않으므로 공백을 빼고 견준다.
    const squash = (text: string) => text.replace(/\s/g, "");
    for (const heading of headings) {
      expect(
        screen.getByRole("heading", {
          name: (name) => squash(name) === squash(heading),
        }),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("radio", { name: /\[교육기관 패키지\] 개인 이용권/ }),
    ).toHaveAttribute("aria-checked", "false");
  });

  it("이용권 카드는 클릭, Enter, Space 로 선택과 해제를 오간다", () => {
    renderPage();
    const card = screen.getByRole("radio");

    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-checked", "true");
    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-checked", "false");

    fireEvent.keyDown(card, { key: "Enter" });
    expect(card).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(card, { key: " " });
    expect(card).toHaveAttribute("aria-checked", "false");

    fireEvent.keyDown(card, { key: "a" });
    expect(card).toHaveAttribute("aria-checked", "false");
  });

  it("PRD-04#6.4 소속 목록은 보는 학생 기준으로 좁혀 읽는다", () => {
    renderPage();
    expect(mocks.matchedHook).toHaveBeenCalledWith(undefined, { narrow: true });
  });

  it("소속기관 한정 상품이 있으면 카드에 상품명과 서버 가격을 보인다", () => {
    mocks.matchedIds = ["t1"];
    mocks.services = [
      group([
        { id: "common", name: "공용 상품", price: 1000, tenantId: null },
        {
          id: "org",
          name: "부산용 서비스 패키지",
          price: 5500,
          tenantId: "t1",
        },
      ]),
    ];
    renderPage();
    const card = screen.getByRole("radio");

    expect(card).toHaveTextContent("부산용 서비스 패키지");
    expect(card).toHaveTextContent("이용료5,500원");
    expect(card).not.toHaveTextContent("별도문의");
    expect(card).not.toHaveTextContent("[교육기관 패키지] 개인 이용권");
    expect(screen.getByText("5,500원")).toHaveClass("font-bold");
  });

  it("가격이 보일 때 카드를 누르면 신청 화면으로 가고 선택 토글은 하지 않는다", () => {
    mocks.matchedIds = ["t1"];
    mocks.services = [group([{ name: "부산용", price: 5500, tenantId: "t1" }])];
    renderPage();
    const card = screen.getByRole("radio");

    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });

    expect(mocks.navigate).toHaveBeenCalledTimes(3);
    expect(mocks.navigate).toHaveBeenCalledWith("/checkout");
    expect(card).toHaveAttribute("aria-checked", "false");
  });

  it("소속기관 한정 상품이 보이지 않으면 기존 별도문의 카드를 유지한다", () => {
    const orgGroup = group([
      { id: "org", name: "부산용 서비스 패키지", price: 5500, tenantId: "t1" },
    ]);
    const cases: [string, () => void][] = [
      [
        "소속 불일치",
        () => {
          mocks.matchedIds = ["other"];
        },
      ],
      [
        "조회 오류",
        () => {
          mocks.error = new Error("fail");
        },
      ],
      [
        "로딩 중",
        () => {
          mocks.loading = true;
        },
      ],
    ];
    for (const [, setup] of cases) {
      mocks.services = [orgGroup];
      mocks.matchedIds = ["t1"];
      mocks.error = null;
      mocks.loading = false;
      setup();
      const { unmount } = renderPage();
      const card = screen.getByRole("radio");
      expect(card).toHaveTextContent("[교육기관 패키지] 개인 이용권");
      expect(card).toHaveTextContent("별도문의");
      unmount();
    }
  });

  it("도입 상담 박스는 같은 탭에서 이용안내로 가는 링크 하나다", () => {
    renderPage();
    const link = screen.getByRole("link", { name: /도입 상담 문의/ });

    expect(link).toHaveAttribute("href", USAGE_GUIDE_PATH);
    expect(link).not.toHaveAttribute("target");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("용어 표준에 맞춰 선생님 화면, 개인종합코칭, 담임 선생님, 전체 관리자를 쓴다", () => {
    const { container } = renderPage();
    const text = container.textContent ?? "";

    expect(text).toContain("선생님 화면에서 한눈에 확인할 수 있습니다");
    expect(text).toContain("개인종합코칭 기능이 있어서");
    expect(text).toContain("담임 선생님, 전체 관리자, 본사 권한을");
    expect(text).not.toContain("교사용 통합관리 화면");
    expect(text).not.toContain("학생종합코칭");
    expect(text).not.toContain("담임교사");
    expect(text).not.toContain("학교관리자");
  });

  it("가운뎃점 없이 쉼표와 와/과로 바꾼 문구를 그린다", () => {
    const { container } = renderPage();
    const text = container.textContent ?? "";

    expect(text).toContain("서비스제공과 이용신청");
    expect(text).toContain("학교와 교육기관을 대상으로");
    expect(text).toContain("학습진단, 목표관리, 성장설계, 수행평가");
    expect(text).toContain("선생님, 학생, 학부모 모두에게");
    expect(text).toContain("주간과 월간 리포트");
    expect(text).toContain("권한별 접근관리와 기록");
    expect(text).not.toMatch(/\u00b7/);
  });
});
