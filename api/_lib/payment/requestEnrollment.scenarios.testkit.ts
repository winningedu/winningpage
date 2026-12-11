// request-enrollment 시나리오 표. 이전 핸들러(api/_routes/request-enrollment.ts, 삭제됨)가 낸 결과는 recorded/request-enrollment.json 에 있다.
// 이전 바디 { error } 는 problem 으로 바뀌고 next 표가 그 매핑이다. 이전 바디에 한국어 문구가 있으면 같은 문구를 쓰고, 없던 곳(no_linked_parent 등)은 새 문장을 쓴다.
// 인증이 상품 검사보다 먼저가 되어(user 미들웨어) 토큰 없는 요청은 상품이 틀려도 401 이다(이전은 400 이 먼저).

import {
  type PaymentKit,
  problem,
  type Scenario,
} from "#api/_lib/payment/paymentParity.testkit.js";

const FAIL = "결제요청에 실패했습니다.";
const QTY = "결제 수량이 올바르지 않습니다.";
const NOT_SELLING = "판매 중이 아닌 상품이 포함되어 있습니다.";

interface ProductRow {
  id: string;
  slug: string;
  service_key: string;
  name: string;
  list_price: number | null;
  price: number | null;
  is_active: boolean;
  is_orderable: boolean;
  addon_only: boolean;
  program_key: string | null;
}

const product = (over: Partial<ProductRow> = {}): ProductRow => ({
  id: "p1",
  slug: "suhaeng-monthly",
  service_key: "suhaeng",
  name: "위닝 수행평가",
  list_price: 10000,
  price: 9000,
  is_active: true,
  is_orderable: true,
  addon_only: false,
  program_key: "suhaeng",
  ...over,
});

const addon = (over: Partial<ProductRow> = {}) =>
  product({
    id: "a1",
    slug: "suhaeng-extra",
    name: "[추가 1회] 위닝 수행평가",
    list_price: 2000,
    price: 2000,
    addon_only: true,
    ...over,
  });

function base(
  kit: PaymentKit,
  products: ProductRow[] = [product()],
  rpcRow: Record<string, unknown> = {
    order_id: "order_db",
    amount: 9000,
    discount_amount: 0,
  },
) {
  kit.state.user = { id: "student-1", email: "s@example.com" } as never;
  kit.state.rows.profiles = (filters) =>
    filters.id === "student-1"
      ? { member_type: "student" }
      : { name: "학부모" };
  kit.state.rows.parent_child_links = () => ({ parent_id: "parent-1" });
  kit.state.rows.products = () => products;
  kit.state.rpc.fn_request_enrollment = () => ({ data: [rpcRow], error: null });
}

const call = (
  name: string,
  items: unknown,
  setup: (kit: PaymentKit) => void,
  next?: Scenario["next"],
  extra: Partial<Scenario> = {},
): Scenario => ({
  name,
  body: { items },
  setup,
  ...(next ? { next } : {}),
  ...extra,
});

const rpcFails = (code: string) => (kit: PaymentKit) => {
  base(kit, [addon()]);
  kit.state.rpc.fn_request_enrollment = () => ({
    data: null,
    error: { code, message: "x" },
  });
};

export const requestEnrollmentScenarios: Scenario[] = [
  call("상품이 없으면 400", [], base, {
    body: problem(400, "NO_ITEMS_SELECTED", "선택된 상품이 없습니다."),
  }),
  call("id 가 빈 항목은 걸러져 상품 없음 400", [{ id: " " }, {}], base, {
    body: problem(400, "NO_ITEMS_SELECTED", "선택된 상품이 없습니다."),
  }),
  {
    name: "items 가 없는 본문은 상품 없음 400",
    body: {},
    setup: base,
    next: {
      body: problem(400, "NO_ITEMS_SELECTED", "선택된 상품이 없습니다."),
    },
  },
  call(
    "문자열 수량은 400",
    [{ id: "a1", quantity: "2" }],
    (kit) => base(kit, [addon()]),
    { body: problem(400, "INVALID_QUANTITY", QTY) },
  ),
  call(
    "소수 수량은 400",
    [{ id: "a1", quantity: 1.5 }],
    (kit) => base(kit, [addon()]),
    { body: problem(400, "INVALID_QUANTITY", QTY) },
  ),
  call(
    "같은 상품이 두 번이면 400",
    [
      { id: "a1", quantity: 1 },
      { id: "a1", quantity: 2 },
    ],
    (kit) => base(kit, [addon()]),
    {
      body: problem(
        400,
        "DUPLICATE_PRODUCT",
        "중복된 상품이 포함되어 있습니다.",
      ),
    },
  ),
  call(
    "토큰이 없으면 401",
    [{ id: "p1" }],
    base,
    { body: problem(401, "UNAUTHENTICATED", "로그인이 필요합니다.") },
    { headers: { authorization: "" } },
  ),
  call(
    "토큰이 없고 상품도 없으면 이전은 400, 새 라우트는 401",
    [],
    base,
    {
      status: 401,
      body: problem(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    },
    { headers: { authorization: "" } },
  ),
  call(
    "만료된 토큰은 401",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.state.user = null;
    },
    { body: problem(401, "UNAUTHENTICATED", "로그인이 필요합니다.") },
  ),
  call(
    "QA 학생은 403 이고 주문을 만들지 않는다",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.state.rows.qa_accounts = () => ({ profile_id: "student-1" });
    },
    {
      body: problem(
        403,
        "QA_ACCOUNT_RESTRICTED",
        "QA 계정이라 이 기능은 작동하지 않아요.",
      ),
    },
  ),
  call(
    "프로필 조회 오류는 500",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.selectErrors.profiles = { message: "db" };
    },
    { body: problem(500, "ENROLLMENT_REQUEST_FAILED", FAIL) },
  ),
  call(
    "학생이 아니면 403",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.state.rows.profiles = () => ({ member_type: "parent" });
    },
    {
      body: problem(403, "STUDENT_ONLY", "학생 회원만 이용할 수 있습니다."),
    },
  ),
  call(
    "학부모 연결 조회 오류는 500",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.selectErrors.parent_child_links = { message: "db" };
    },
    { body: problem(500, "ENROLLMENT_REQUEST_FAILED", FAIL) },
  ),
  call(
    "연결된 학부모가 없으면 409 no_linked_parent",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.state.rows.parent_child_links = () => null;
    },
    {
      body: problem(
        409,
        "NO_LINKED_PARENT",
        "연결된 학부모가 없어 결제를 요청할 수 없습니다.",
      ),
    },
  ),
  call(
    "상품 조회 오류는 500",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.selectErrors.products = { message: "db" };
    },
    {
      body: problem(
        500,
        "PRODUCTS_LOAD_FAILED",
        "상품 정보를 불러오지 못했습니다.",
      ),
    },
  ),
  call("판매 중이 아닌 상품이 섞이면 400", [{ id: "p1" }, { id: "p2" }], base, {
    body: problem(400, "PRODUCT_NOT_ORDERABLE", NOT_SELLING),
  }),
  call("일반 상품 수량 2 는 400", [{ id: "p1", quantity: 2 }], base, {
    body: problem(400, "INVALID_QUANTITY", QTY),
  }),
  call(
    "추가 이용권 수량 11 은 400",
    [{ id: "a1", quantity: 11 }],
    (kit) => base(kit, [addon()]),
    { body: problem(400, "INVALID_QUANTITY", QTY) },
  ),
  call(
    "추가 이용권 수량 0 은 400",
    [{ id: "a1", quantity: 0 }],
    (kit) => base(kit, [addon()]),
    { body: problem(400, "INVALID_QUANTITY", QTY) },
  ),
  call(
    "수량을 생략하면 1 이고 금액은 서버가 다시 계산한다",
    [{ id: "p1" }],
    base,
  ),
  call(
    "추가 이용권 수량 2 는 금액을 두 배로 계산한다",
    [{ id: "a1", quantity: 2 }],
    (kit) =>
      base(kit, [addon()], {
        order_id: "order_db",
        amount: 4000,
        discount_amount: 0,
      }),
  ),
  call(
    "상품 둘이면 주문명은 첫 상품 외 1건이다",
    [{ id: "p1" }, { id: "a1", quantity: 3 }],
    (kit) =>
      base(kit, [product(), addon()], {
        order_id: "order_db",
        amount: 15000,
        discount_amount: 0,
      }),
  ),
  call(
    "연결된 학부모 이름이 없으면 parentName 은 null",
    [{ id: "p1" }],
    (kit) => {
      base(kit);
      kit.state.rows.profiles = (filters) =>
        filters.id === "student-1" ? { member_type: "student" } : null;
    },
  ),
  call(
    "RPC 가 WC043 이면 409 duplicate_open_request",
    [{ id: "a1" }],
    rpcFails("WC043"),
    {
      body: problem(
        409,
        "DUPLICATE_OPEN_REQUEST",
        "이미 처리 중인 결제 요청이 있습니다.",
      ),
    },
  ),
  call(
    "RPC 가 WC042 이면 409 no_linked_parent",
    [{ id: "a1" }],
    rpcFails("WC042"),
    {
      body: problem(
        409,
        "NO_LINKED_PARENT",
        "연결된 학부모가 없어 결제를 요청할 수 없습니다.",
      ),
    },
  ),
  call("RPC 가 WC001 이면 400", [{ id: "a1" }], rpcFails("WC001"), {
    body: problem(400, "INVALID_AMOUNT", "결제 금액이 올바르지 않습니다."),
  }),
  call(
    "RPC 가 WC067 이면 409 addon_requires_live_grant",
    [{ id: "a1" }],
    rpcFails("WC067"),
    {
      body: problem(
        409,
        "ADDON_REQUIRES_LIVE_GRANT",
        "추가 이용권은 이용 중인 서비스가 있어야 구매할 수 있습니다.",
      ),
    },
  ),
  call("RPC 가 WC068 이면 400", [{ id: "a1" }], rpcFails("WC068"), {
    body: problem(400, "INVALID_QUANTITY", QTY),
  }),
  ...["WC064", "WC065", "WC066"].map((code) =>
    call(`RPC 가 ${code} 이면 409 범용 실패`, [{ id: "a1" }], rpcFails(code), {
      body: problem(409, "ENROLLMENT_REQUEST_FAILED", FAIL),
    }),
  ),
  call("RPC 가 그 밖의 오류면 500", [{ id: "a1" }], rpcFails("XX000"), {
    body: problem(500, "ENROLLMENT_REQUEST_FAILED", FAIL),
  }),
  call(
    "RPC 응답에 amount 가 없으면 500",
    [{ id: "p1" }],
    (kit) => base(kit, [product()], { order_id: "order_db" }),
    { body: problem(500, "ENROLLMENT_REQUEST_FAILED", FAIL) },
  ),
];
