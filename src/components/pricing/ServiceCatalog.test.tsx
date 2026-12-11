import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import ServiceCatalog from "@/components/pricing/ServiceCatalog";
import type { ServiceGroup, ServiceProduct } from "@/lib/products";

// 번들 구성 조회는 이 테스트의 관심사가 아니다(org 한정 상품 없음).
vi.mock("@/components/mypage/bundleComposition", () => ({
  useBundleCompositionMap: () => new Map(),
}));

const NOTICE = "위닝 콜멘토 서비스는 2026년 말부터 제공될 예정입니다.";

function product(id: string, name: string, isOrderable = true): ServiceProduct {
  return {
    id,
    name,
    listPrice: 10000,
    price: 9000,
    badge: null,
    recommended: false,
    isOrderable,
    tenantId: null,
    saleEndsAt: null,
  };
}

function group(key: string, name: string, products: ServiceProduct[]) {
  return { key, name, desc: "", order: 1, products } as ServiceGroup;
}

function renderCatalog(
  services: ServiceGroup[],
  serviceNotices?: Partial<Record<string, string>>,
) {
  return render(
    <MemoryRouter>
      <ServiceCatalog
        services={services}
        selected={{}}
        onToggle={() => {}}
        {...(serviceNotices ? { serviceNotices } : {})}
      />
    </MemoryRouter>,
  );
}

describe("ServiceCatalog serviceNotices", () => {
  const mentor = group("mentor", "위닝 콜멘토", [product("m1", "콜멘토 1회")]);
  const goal = group("goal", "위닝 목표관리", [product("g1", "목표 1개월")]);

  it("넘긴 서비스 블록에만 안내 문구를 표시한다", () => {
    renderCatalog([goal, mentor], { mentor: NOTICE });
    const mentorBlock = screen
      .getByText("위닝 콜멘토", { selector: "h2, h3, p, span, div" })
      .closest("section") as HTMLElement;
    const goalBlock = screen
      .getByText("위닝 목표관리", { selector: "h2, h3, p, span, div" })
      .closest("section") as HTMLElement;
    expect(within(mentorBlock).getByText(NOTICE)).toBeInTheDocument();
    expect(within(goalBlock).queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it("플랜이 1개뿐인 서비스에서도 표시한다", () => {
    renderCatalog([mentor], { mentor: NOTICE });
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("넘기지 않으면 표시하지 않는다", () => {
    renderCatalog([mentor]);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});

describe("ServiceCatalog 주문 불가 상품", () => {
  function renderWith(
    services: ServiceGroup[],
    onToggle = vi.fn(),
    selected: Record<string, string> = {},
  ) {
    render(
      <MemoryRouter>
        <ServiceCatalog
          services={services}
          selected={selected}
          onToggle={onToggle}
        />
      </MemoryRouter>,
    );
    return onToggle;
  }

  it("카드는 보이지만 disabled 이고 클릭해도 onToggle 을 부르지 않는다", () => {
    const mentor = group("mentor", "위닝 콜멘토", [
      product("m1", "[1회] 콜멘토", false),
    ]);
    const onToggle = renderWith([mentor]);
    const radio = screen.getByRole("radio", { name: /콜멘토/ });
    expect(radio).toBeDisabled();
    fireEvent.click(radio);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("화살표 이동은 주문 불가 상품을 건너뛴다", () => {
    const goal = group("goal", "위닝 목표관리", [
      product("g1", "[1개월] 목표"),
      product("g2", "[3개월] 목표", false),
      product("g3", "[6개월] 목표"),
    ]);
    const onToggle = renderWith([goal], vi.fn(), { goal: "g1" });
    fireEvent.keyDown(screen.getByRole("radio", { name: /1개월/ }), {
      key: "ArrowDown",
    });
    expect(onToggle).toHaveBeenCalledWith("goal", "g3");
  });

  it("주문 가능 상품이 하나뿐이면 화살표로 아무것도 바꾸지 않는다", () => {
    const goal = group("goal", "위닝 목표관리", [
      product("g1", "[1개월] 목표"),
      product("g2", "[3개월] 목표", false),
    ]);
    const onToggle = renderWith([goal], vi.fn(), { goal: "g1" });
    fireEvent.keyDown(screen.getByRole("radio", { name: /1개월/ }), {
      key: "ArrowDown",
    });
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("전부 주문 불가인 그룹은 어떤 탭 정지점도 만들지 않는다", () => {
    const mentor = group("mentor", "위닝 콜멘토", [
      product("m1", "[1회] 콜멘토", false),
    ]);
    renderWith([mentor]);
    expect(screen.getByRole("radio", { name: /콜멘토/ })).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });
});

describe("ServiceCatalog 가격 표시", () => {
  const priced = (badge: string | null, listPrice: number, price: number) =>
    group("goal", "위닝 목표관리", [
      { ...product("g1", "[1개월] 목표"), listPrice, price, badge },
    ]);

  it("배지 글이 있어도 할인율은 정가와 판매가로 계산해 보인다", () => {
    renderCatalog([priced("약 11% 할인", 40000, 36000)]);
    expect(screen.queryByText(/11%/)).not.toBeInTheDocument();
    expect(screen.getByRole("radio")).toHaveTextContent("10% 할인");
    expect(screen.getByRole("radio")).toHaveTextContent("10%할인");
  });

  it("계산한 할인율이 없으면 배지 글을 보인다", () => {
    renderCatalog([priced("회원가입 시 1회 무료", 10000, 10000)]);
    expect(screen.getByRole("radio")).toHaveTextContent("회원가입 시 1회 무료");
  });

  it("라디오 이름에 정가와 판매가 라벨이 들어간다", () => {
    renderCatalog([priced(null, 40000, 36000)]);
    expect(
      screen.getByRole("radio", { name: /정가\s*40,000원.*판매가\s*36,000원/ }),
    ).toBeInTheDocument();
  });

  it("서비스 제목 단계는 기본 h2 이고 headingLevel={3} 이면 h3 이다", () => {
    renderCatalog([priced(null, 40000, 36000)]);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "위닝 목표관리",
    );
    render(
      <MemoryRouter>
        <ServiceCatalog
          services={[priced(null, 40000, 36000)]}
          selected={{}}
          onToggle={() => {}}
          headingLevel={3}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
      "위닝 목표관리",
    );
  });
});

describe("ServiceCatalog 서비스 설명", () => {
  it("설명의 줄바꿈을 화면에서도 줄로 나눈다", () => {
    const goal = {
      ...group("goal", "위닝 목표관리", [product("g1", "목표 1개월")]),
      desc: "첫 문장.\n둘째 문장.",
    } as ServiceGroup;
    renderCatalog([goal]);
    expect(screen.getByText(/첫 문장\./)).toHaveClass("whitespace-pre-line");
  });
});

describe("ServiceCatalog locked", () => {
  const goal = group("goal", "위닝 목표관리", [
    product("g1", "[1개월] 목표"),
    product("g2", "[3개월] 목표"),
  ]);

  function renderLocked() {
    const onToggle = vi.fn();
    render(
      <MemoryRouter>
        <ServiceCatalog
          services={[goal]}
          selected={{ goal: "g1" }}
          onToggle={onToggle}
          locked
        />
      </MemoryRouter>,
    );
    return onToggle;
  }

  it("잠기면 화살표와 Escape 에 포커스 이동도 기본 동작 차단도 하지 않는다", () => {
    const onToggle = renderLocked();
    const first = screen.getByRole("radio", { name: /1개월/ });
    first.focus();

    expect(fireEvent.keyDown(first, { key: "ArrowDown" })).toBe(true);
    expect(fireEvent.keyDown(first, { key: "Escape" })).toBe(true);

    expect(first).toHaveFocus();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("잠기면 라디오가 aria-disabled 로 알려진다", () => {
    renderLocked();
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveAttribute("aria-disabled", "true");
    }
  });
});

describe("ServiceCatalog 추천 배지", () => {
  it("추천 상품의 배지는 좁은 폭에서도 숨기지 않고, 추천이 아닌 상품에는 없다", () => {
    const plain = product("p1", "일반 상품");
    const picked = { ...product("p2", "추천 상품"), recommended: true };
    renderCatalog([group("goal", "위닝 목표관리", [plain, picked])]);
    const badges = screen.getAllByText("추천");
    expect(badges).toHaveLength(1);
    expect(badges[0]).not.toHaveClass("hidden");
    expect(badges[0]).toHaveClass("inline-block");
  });
});
