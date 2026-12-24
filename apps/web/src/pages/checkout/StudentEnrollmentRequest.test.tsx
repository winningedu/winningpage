import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonProduct } from "@/lib/products";

const mocks = vi.hoisted(() => ({
  site: {
    key: "winning",
    get linkCodeName() {
      return this.key === "schoolmentor" ? "학생 고유코드" : "연결코드";
    },
    features: { studentEnrollment: true },
  },
  parentLink: { parentId: "parent-1" } as { parentId: string } | null,
  addons: [] as unknown[],
  allowed: {} as Record<string, boolean | null>,
  post: vi.fn(),
  session: true,
  getPurchased: vi.fn(),
  eligibility: vi.fn(),
  navigate: vi.fn(),
  services: [] as unknown[],
  entitlementCalls: [] as string[],
}));

vi.mock("@/config/site", () => ({ site: mocks.site }));
vi.mock("react-router", async () => {
  const { createElement } = await import("react");
  return {
    useNavigate: () => mocks.navigate,
    Link: ({ to, children }: { to: string; children: unknown }) =>
      createElement("a", { href: to }, children as never),
  };
});
// 번들 구성 훅은 react-query 라 이 테스트의 관심 밖이다(이 화면의 카탈로그 구성 줄만 쓴다).
vi.mock("@/lib/bundleComposition", () => ({
  useBundleCompositionMap: () => new Map(),
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "student-1" } }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(
          args[0] === "checkout/self-purchase"
            ? await mocks.eligibility()
            : await mocks.getPurchased(...args),
        ),
    }),
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
  hasSession: async () => mocks.session,
}));
vi.mock("@/lib/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/products")>()),
  useProducts: () => ({
    services: mocks.services,
    addons: mocks.addons,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchedTenantIds: () => ({ ids: [], loaded: true }),
}));
vi.mock("@/lib/entitlement", () => ({
  fetchEntitlement: async (serviceKey: string) => {
    mocks.entitlementCalls.push(serviceKey);
    return { allowed: mocks.allowed[serviceKey] ?? null };
  },
}));
vi.mock("@/lib/parentLink", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/parentLink")>()),
  getApprovedParentLink: async () => mocks.parentLink,
}));

import { ApiError } from "@/lib/http/client";
import StudentEnrollmentRequest from "@/pages/checkout/StudentEnrollmentRequest";

function addon(serviceKey: string, serviceName: string): AddonProduct {
  return {
    id: `${serviceKey}-extra`,
    name: `[추가 1회] ${serviceName}`,
    listPrice: 2000,
    price: 2000,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
    serviceKey,
    serviceName,
  };
}

function renderPage() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <StudentEnrollmentRequest />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.services = [];
  mocks.getPurchased.mockReset();
  mocks.getPurchased.mockResolvedValue({ items: [] });
  mocks.eligibility.mockReset();
  mocks.eligibility.mockResolvedValue({ eligible: false });
  mocks.navigate.mockReset();
  mocks.addons = [
    addon("suhaeng", "위닝 수행평가"),
    addon("inquiry", "위닝 심화탐구"),
  ];
  mocks.allowed = { suhaeng: true, inquiry: false };
  mocks.post.mockReset();
  mocks.session = true;
  mocks.entitlementCalls = [];
  mocks.parentLink = { parentId: "parent-1" };
  mocks.site.key = "winning";
});

describe("StudentEnrollmentRequest 추가 이용권", () => {
  it("이용권이 있는 서비스의 추가 이용권만 보인다", async () => {
    renderPage();
    expect(await screen.findByText("[추가 1회] 위닝 수행평가")).toBeTruthy();
    expect(screen.queryByText("[추가 1회] 위닝 심화탐구")).toBeNull();
  });

  it("이용권이 있는 서비스가 없으면 섹션을 그리지 않는다", async () => {
    mocks.allowed = { suhaeng: false, inquiry: null };
    renderPage();
    await waitFor(() => expect(mocks.entitlementCalls).toHaveLength(2));
    await Promise.resolve();
    expect(screen.queryByText(/이용권 추가/)).toBeNull();
  });

  it("2회를 고르면 합계가 4,000원이고 요청 body 에 수량이 담긴다", async () => {
    mocks.post.mockResolvedValue({
      orderId: "order_1",
      orderName: "[추가 1회] 위닝 수행평가",
      listAmount: 4000,
      discountAmount: 0,
      amount: 4000,
      parentName: "학부모",
    });
    renderPage();
    const plus = await screen.findByRole("button", {
      name: "위닝 수행평가 추가 수량 늘리기",
    });
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(screen.getAllByText("4,000원").length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "request-enrollment",
      expect.objectContaining({
        json: { items: [{ id: "suhaeng-extra", quantity: 2 }] },
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
  });

  it("서비스를 고르면 하단 바 결제 요청 버튼 옆에 부모 결제 안내글이 보인다", async () => {
    renderPage();
    expect(
      screen.queryByText(/회원연결된 부모님이 결제를 완료하여야/),
    ).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    const notice = screen.getByText(
      "결제 요청을 보내고 연결된 학부모님이 결제를 마쳐야 서비스를 이용할 수 있어요.",
    );
    const button = screen.getByRole("button", { name: "결제 요청" });
    expect(button.parentElement?.contains(notice)).toBe(true);
    expect(
      screen.queryByText(
        "학생 본인 결제가 어려우면 학부모님과 연결해 결제할 수 있어요.",
      ),
    ).toBeNull();
  });

  it("이용권 없음 응답이면 안내 문구를 모달로 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "ADDON_REQUIRES_LIVE_GRANT",
        detail: "서버 원문",
      }),
    );
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
    expect(
      await screen.findByText(
        "이용 중인 서비스의 추가 이용권만 요청할 수 있어요.",
      ),
    ).toBeTruthy();
  });
});

describe("StudentEnrollmentRequest 하단 요약", () => {
  async function pickTwo() {
    mocks.addons = [{ ...addon("suhaeng", "위닝 수행평가"), price: 1500 }];
    renderPage();
    const plus = await screen.findByRole("button", {
      name: "위닝 수행평가 추가 수량 늘리기",
    });
    fireEvent.click(plus);
    return plus;
  }
  const bar = () => {
    const element = document.querySelector<HTMLElement>("[data-pay-bar]");
    if (!element) throw new Error("no pay bar");
    return within(element);
  };

  it("할인 줄 이름이 장기이용 할인이고 정가 합계는 두지 않는다", async () => {
    await pickTwo();
    expect(bar().getByText("장기이용 할인")).toBeTruthy();
    expect(bar().getByText("-500원")).toBeTruthy();
    expect(bar().queryByText("할인 금액")).toBeNull();
    expect(bar().queryByText("정가 합계")).toBeNull();
  });

  it("수량을 올리면 총 결제 금액이 단가만큼 늘어난다", async () => {
    const plus = await pickTwo();
    expect(bar().getByText("1,500원")).toBeTruthy();
    fireEvent.click(plus);
    expect(bar().getByText("3,000원")).toBeTruthy();
    expect(bar().getByText("-1,000원")).toBeTruthy();
  });
});

describe("StudentEnrollmentRequest 학부모 미연결 모달 코드 명칭", () => {
  async function openFailModal() {
    mocks.parentLink = null;
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
    return screen.findByText(/아직 연결된 학부모 계정이 없어요/);
  }

  it("스쿨멘토는 학생 고유코드로 안내한다", async () => {
    mocks.site.key = "schoolmentor";
    const body = await openFailModal();
    expect(body.textContent).toContain("학생 고유코드");
    expect(body.textContent).not.toContain("연결코드");
  });

  it("위닝에듀는 연결코드로 안내한다", async () => {
    const body = await openFailModal();
    expect(body.textContent).toContain("내 연결코드");
  });
});

describe("StudentEnrollmentRequest 부산 특가 재구매", () => {
  const product = (id: string, name: string) => ({
    id,
    name,
    listPrice: 9900,
    price: 9900,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
  });

  beforeEach(() => {
    mocks.services = [
      {
        key: "special",
        name: "부산 특가",
        desc: "",
        order: 1,
        products: [product("b1", "부산 9900 상품")],
      },
    ];
  });

  it("busan-9900 을 이미 결제했어도 특가 서비스가 보이고 구매 이력을 읽지 않는다", async () => {
    mocks.getPurchased.mockResolvedValue({
      items: [{ product_slug: "busan-9900" }],
    });
    renderPage();

    expect(
      (await screen.findAllByText("부산 9900 상품")).length,
    ).toBeGreaterThan(0);
    expect(mocks.getPurchased).not.toHaveBeenCalledWith(
      "checkout/purchased-products",
      expect.anything(),
    );
  });
});

describe("StudentEnrollmentRequest 요청 실패 분기", () => {
  async function submit() {
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
  }

  const fail = (status: number | null, code: string) =>
    mocks.post.mockRejectedValue(
      new ApiError({ status, code, detail: "서버 원문" }),
    );

  it("NO_LINKED_PARENT 는 학부모 미연결 모달을 띄운다", async () => {
    fail(409, "NO_LINKED_PARENT");
    await submit();
    expect(
      await screen.findByText(/아직 연결된 학부모 계정이 없어요/),
    ).toBeTruthy();
  });

  it("DUPLICATE_OPEN_REQUEST 는 진행 중인 요청 안내를 보인다", async () => {
    fail(409, "DUPLICATE_OPEN_REQUEST");
    await submit();
    expect(
      await screen.findByText("이미 진행 중인 결제 요청이 있어요."),
    ).toBeTruthy();
  });

  it.each([
    [500, "ENROLLMENT_REQUEST_FAILED"],
    [400, "INVALID_QUANTITY"],
    [409, "PRODUCT_NOT_ORDERABLE"],
    [null, "NETWORK"],
  ])("그 밖의 실패(%s %s)는 범용 실패 안내를 보인다", async (status, code) => {
    fail(status, code);
    await submit();
    expect(await screen.findByText("결제 요청에 실패했어요.")).toBeTruthy();
  });

  it("로그인 세션이 없으면 서버를 부르지 않고 미연결 모달을 띄운다", async () => {
    mocks.session = false;
    await submit();
    expect(
      await screen.findByText(/아직 연결된 학부모 계정이 없어요/),
    ).toBeTruthy();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("실패한 같은 요청을 다시 보내면 같은 키이고, 성공한 뒤에는 새 키다", async () => {
    fail(null, "NETWORK");
    await submit();
    await screen.findByText("결제 요청에 실패했어요.");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    mocks.post.mockResolvedValue({
      orderId: "order_1",
      orderName: "x",
      listAmount: 2000,
      discountAmount: 0,
      amount: 2000,
      parentName: null,
    });
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2));

    const keys = mocks.post.mock.calls.map(
      (call) =>
        (call[1] as { headers: Record<string, string> }).headers[
          "Idempotency-Key"
        ],
    );
    expect(keys[1]).toBe(keys[0]);
  });

  it("서버 응답(5xx)을 받은 뒤 다시 보내면 새 키를 쓴다", async () => {
    fail(500, "ENROLLMENT_REQUEST_FAILED");
    await submit();
    await screen.findByText("결제 요청에 실패했어요.");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    fireEvent.click(await screen.findByRole("button", { name: "결제 요청" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2));

    const keys = mocks.post.mock.calls.map(
      (call) =>
        (call[1] as { headers: Record<string, string> }).headers[
          "Idempotency-Key"
        ],
    );
    expect(keys[1]).not.toBe(keys[0]);
  });
});

describe("StudentEnrollmentRequest 생년월일 안내", () => {
  const PROFILE = {
    id: "student-1",
    name: "김학생",
    email: null,
    phone: null,
    guardian_phone: null,
    region: null,
    school_type: null,
    school_name: null,
    member_type: "student",
    role: "user",
    birth_date: null as string | null,
    gender: null,
    time_zone: "Asia/Seoul",
    marketing_agreed: null,
    ads_agreed: null,
  };

  function mockProfile(birthDate: string | null) {
    mocks.getPurchased.mockImplementation(async (path: string) =>
      path === "mypage/profile"
        ? { ...PROFILE, birth_date: birthDate }
        : { items: [] },
    );
  }

  it("생년월일이 없으면 입력 전에는 동의만으로 승인할 수 없다는 안내와 입력 칸 링크를 보인다", async () => {
    mockProfile(null);
    renderPage();

    expect(
      await screen.findByText(
        /생년월일을 입력하면 만 14세 이상은 학부모 연결 없이 바로 결제할 수 있어요/,
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "생년월일 입력하러 가기" })
        .getAttribute("href"),
    ).toBe("/mypage?tab=profile#birth-date");
  });

  it("생년월일이 있으면 안내를 그리지 않는다", async () => {
    mockProfile("2010-03-04");
    renderPage();

    await waitFor(() =>
      expect(mocks.getPurchased).toHaveBeenCalledWith(
        "mypage/profile",
        expect.anything(),
      ),
    );
    await Promise.resolve();
    expect(
      screen.queryByText(
        /생년월일을 입력하면 만 14세 이상은 학부모 연결 없이 바로 결제할 수 있어요/,
      ),
    ).toBeNull();
  });
});

// decisions parent-student-payment (2)-1, (1)-2, (2)-4: 만 14세 이상 학생은 학부모 연결 없이 본인 명의로 바로 결제한다.
describe("StudentEnrollmentRequest 학생 본인 결제", () => {
  const ORDER = {
    orderId: "order_self_1",
    orderName: "x",
    listAmount: 2000,
    discountAmount: 0,
    amount: 2000,
    parentName: null,
  };

  beforeEach(() => {
    mocks.eligibility.mockResolvedValue({ eligible: true });
    mocks.parentLink = null;
  });

  async function selectAddon() {
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
  }

  async function pay() {
    await selectAddon();
    fireEvent.click(await screen.findByRole("button", { name: "결제하기" }));
  }

  it("본인 결제가 가능하면 학부모 연결 결제 안내글을 보인다", async () => {
    await selectAddon();

    const notice = await screen.findByText(
      "학생 본인 결제가 어려우면 학부모님과 연결해 결제할 수 있어요.",
    );
    const button = screen.getByRole("button", { name: "결제하기" });
    expect(button.parentElement?.contains(notice)).toBe(true);
  });

  it("결제 요청 버튼과 학부모 결제 안내를 보이지 않는다", async () => {
    await pay();

    expect(screen.queryByRole("button", { name: "결제 요청" })).toBeNull();
    expect(screen.queryByText(/회원연결된 부모님이/)).toBeNull();
    expect(
      screen.getByRole("heading", { name: "결제할 서비스를 선택해 주세요" }),
    ).toBeTruthy();
  });

  it("학부모 연결 없이 selfPurchase 주문을 만들고 그 주문의 결제 화면으로 간다", async () => {
    mocks.post.mockResolvedValue(ORDER);
    await pay();

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        "/checkout?order=order_self_1",
      ),
    );
    expect(mocks.post.mock.calls[0]?.[1]).toMatchObject({
      json: {
        selfPurchase: true,
        items: [{ id: "suhaeng-extra", quantity: 1 }],
      },
    });
    expect(screen.queryByText(/아직 연결된 학부모 계정이 없어요/)).toBeNull();
  });

  it.each([
    [409, "ADDON_REQUIRES_LIVE_GRANT", /추가 이용권만 결제할 수 있어요/],
    [403, "STUDENT_AGE_NOT_ELIGIBLE", /서버 원문/],
    [500, "ENROLLMENT_REQUEST_FAILED", /^잠시 후 다시 시도해 주세요\.$/],
  ])(
    "주문 생성 실패(%s %s)는 결제 실패 안내를 보인다",
    async (status, code, body) => {
      mocks.post.mockRejectedValue(
        new ApiError({ status, code, detail: "서버 원문" }),
      );
      await pay();

      expect(await screen.findByText("결제를 시작하지 못했어요.")).toBeTruthy();
      expect(screen.getByText(body)).toBeTruthy();
      expect(mocks.navigate).not.toHaveBeenCalled();
    },
  );

  it("주문 생성이 TIME_ZONE_REQUIRED 로 막히면 시간대 안내를 보이고 결제 화면으로 가지 않는다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 400,
        code: "TIME_ZONE_REQUIRED",
        detail: "서버 원문",
      }),
    );
    await pay();

    expect(await screen.findByText("결제를 시작하지 못했어요.")).toBeTruthy();
    expect(
      screen.getByText(
        "시간대를 확인할 수 없어요. 페이지를 새로 고친 뒤 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("만 14세 이상 학생은 결제하기와 학부모에게 결제 요청 버튼을 함께 본다", async () => {
    await selectAddon();

    expect(
      await screen.findByRole("button", { name: "결제하기" }),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "학부모에게 결제 요청" }),
    ).toBeTruthy();
  });

  it("학부모에게 결제 요청을 누르면 본인 결제가 아니라 요청 주문을 만든다", async () => {
    mocks.parentLink = { parentId: "parent-1" };
    mocks.post.mockResolvedValue({ ...ORDER, parentName: "김부모" });
    await selectAddon();
    fireEvent.click(
      await screen.findByRole("button", { name: "학부모에게 결제 요청" }),
    );

    expect(await screen.findByText("결제 요청이 완료 되었어요!")).toBeTruthy();
    expect(screen.getByText("김부모")).toBeTruthy();
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post.mock.calls[0]?.[1]).toMatchObject({
      json: { items: [{ id: "suhaeng-extra", quantity: 1 }] },
    });
    expect(mocks.post.mock.calls[0]?.[1]).not.toMatchObject({
      json: { selfPurchase: true },
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("학부모에게 결제 요청이 연결된 학부모 없음으로 실패하면 같은 미연결 모달을 보인다", async () => {
    mocks.parentLink = { parentId: "parent-1" };
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "NO_LINKED_PARENT", detail: "x" }),
    );
    await selectAddon();
    fireEvent.click(
      await screen.findByRole("button", { name: "학부모에게 결제 요청" }),
    );

    expect(
      await screen.findByText(/아직 연결된 학부모 계정이 없어요/),
    ).toBeTruthy();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("결제 방법 확인에 실패하면 결제도 요청도 열지 않고 다시 시도를 보인다", async () => {
    mocks.eligibility.mockRejectedValue(new Error("boom"));
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );

    expect(
      await screen.findByText(/결제 방법을 확인하지 못했어요/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "결제 요청" })).toBeNull();
    expect(screen.queryByRole("button", { name: "결제하기" })).toBeNull();

    mocks.eligibility.mockResolvedValue({ eligible: true });
    // 첫 "다시 시도"가 결제 방법 확인의 것이다(뒤의 것은 요금 정보 안내).
    const [retry] = screen.getAllByRole("button", { name: "다시 시도" });
    fireEvent.click(retry as HTMLElement);
    expect(
      await screen.findByRole("button", { name: "결제하기" }),
    ).toBeTruthy();
  });
});

// PRD-04#2.4: 한 카테고리에서는 상품 하나만 고르고, 다른 카테고리의 패키지는 함께 담는다.
describe("StudentEnrollmentRequest 카테고리별 하나 선택", () => {
  const pkg = (id: string, name: string) => ({
    id,
    name,
    listPrice: 9900,
    price: 9900,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
  });
  const category = (key: string, order: number, ids: string[]) => ({
    key,
    name: `카테고리 ${key}`,
    desc: "",
    order,
    products: ids.map((id) => pkg(id, `패키지 ${id}`)),
  });

  it("같은 카테고리는 바꿔 담기고 다른 카테고리의 패키지는 한 주문에 하나씩 함께 담긴다", async () => {
    mocks.services = [category("a", 1, ["a1", "a2"]), category("b", 2, ["b1"])];
    mocks.addons = [];
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "DUPLICATE_OPEN_REQUEST",
        detail: "이미 요청이 있어요.",
      }),
    );
    renderPage();
    const radio = (id: string) =>
      screen.getByRole("radio", { name: new RegExp(`패키지 ${id}`) });
    await screen.findByRole("radio", { name: /패키지 a1/ });

    fireEvent.click(radio("a1"));
    fireEvent.click(radio("a2"));
    fireEvent.click(radio("b1"));

    expect(radio("a1").getAttribute("aria-checked")).toBe("false");
    expect(radio("a2").getAttribute("aria-checked")).toBe("true");
    expect(radio("b1").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "결제 요청" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "request-enrollment",
      expect.objectContaining({
        json: { items: [{ id: "a2" }, { id: "b1" }] },
      }),
    );
  });
});
