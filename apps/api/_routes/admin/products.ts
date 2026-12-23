// /api/admin/products 아래 상품 관리 라우트. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/products", products) 로 붙인다.
// 핸들러는 경로 바로 뒤에 인라인으로 쓰고, 요청 검증과 응답 모양은 packages/shared/products/contract.ts 를 따른다.
// 경로마다 메서드 뒤에 .all(path, methodNotAllowed(...)) 를 단다. 글자 그대로인 /categories 는 /:id 보다 먼저 등록한다.
// 권한: 메뉴 products. GET 은 view, 쓰기는 edit.
// 카테고리는 products.service_key 묶음(이름 service_name, 설명 service_desc)이고, 상품이 아직 없는 카테고리만 product_categories 에 둔다.

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MIN_SALE_PRICE,
  needsBaseMonthlyPrice,
  salePrice,
} from "@winning/core/product/price.js";
import {
  type adminProductSchema,
  categoryCreateBody,
  categoryKeyParams,
  categoryUpdateBody,
  PASS_VALIDITY_DAYS,
  PRODUCT_ERROR,
  packageCreateBody,
  packageUpdateBody,
  type productCategorySchema,
  productCreateBody,
  productIdParams,
  type productListSchema,
  productOrderBody,
  type productOrderSchema,
  productUpdateBody,
  type tenantOptionListSchema,
} from "@winning/shared/products/contract.js";
import type { z } from "zod";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
  validationFailed,
} from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";

type AdminProduct = z.output<typeof adminProductSchema>;
type PackageUpdate = z.output<typeof packageUpdateBody>;
type PackageComponent = PackageUpdate["components"][number];
type ProductCategory = z.output<typeof productCategorySchema>;
type ProductList = z.output<typeof productListSchema>;
type ProductOrder = z.output<typeof productOrderSchema>;
type OrderCategory = ProductOrder["categories"][number];
type ProductRow = Omit<AdminProduct, "is_bundle" | "components">;
type ProductComponent = AdminProduct["components"][number];
type TenantOptionList = z.output<typeof tenantOptionListSchema>;
type ProductTerms = NonNullable<z.output<typeof productUpdateBody>["terms"]>;

const listGuard = admin({
  permission: { key: "products" },
  unhandledMessage: "상품 목록을 불러오지 못했어요.",
  logLabel: "[admin/products]",
});

const categoryCreateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "카테고리를 추가하지 못했어요.",
  logLabel: "[admin/products/categories]",
});

const categoryUpdateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "카테고리 설명을 고치지 못했어요.",
  logLabel: "[admin/products/categories/[key]]",
});

const orderReadGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "노출 순서를 불러오지 못했어요.",
  logLabel: "[admin/products/order]",
});

const orderSaveGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "노출 순서를 저장하지 못했어요.",
  logLabel: "[admin/products/order]",
});

const PRODUCT_COLUMNS =
  "id, service_key, service_name, service_desc, name, list_price, price, is_recommended, is_active, is_orderable, created_at, service_sort_order, sort_order, badge, display_starts_on, display_ends_on, duration_months, session_quota, validity_days, base_monthly_price, program_key, tenant_id";

const COMPONENT_COLUMNS =
  "product_id, program_key, component_product_id, duration_months, session_quota, list_price";

// 목록 읽기에만 쓰는 service_desc, 정렬 칸은 응답에 싣지 않는다.
function toAdminProduct(product: ProductRow, components: ProductComponent[]) {
  return {
    id: product.id,
    service_key: product.service_key,
    service_name: product.service_name,
    name: product.name,
    list_price: product.list_price,
    price: product.price,
    is_recommended: product.is_recommended,
    is_active: product.is_active,
    is_orderable: product.is_orderable,
    created_at: product.created_at,
    badge: product.badge,
    display_starts_on: product.display_starts_on,
    display_ends_on: product.display_ends_on,
    duration_months: product.duration_months,
    session_quota: product.session_quota,
    validity_days: product.validity_days,
    base_monthly_price: product.base_monthly_price,
    program_key: product.program_key,
    tenant_id: product.tenant_id,
    is_bundle: components.length > 0,
    components,
  };
}

function toComponent(item: ProductComponent): ProductComponent {
  return {
    program_key: item.program_key,
    component_product_id: item.component_product_id,
    duration_months: item.duration_months,
    session_quota: item.session_quota,
    list_price: item.list_price,
  };
}

const productUpdateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "상품을 고치지 못했어요.",
  logLabel: "[admin/products/id]",
});

const productCreateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "상품을 등록하지 못했어요.",
  logLabel: "[admin/products]",
});

// 부여 함수가 읽는 칸. 월 입력은 개월, 일자 입력은 유효 일수다.
function termColumns(
  validity: ProductTerms["validity"],
  sessionQuota: number | null,
) {
  return {
    duration_months: validity.unit === "month" ? validity.value : null,
    session_quota: sessionQuota,
    validity_days: validity.unit === "day" ? validity.value : null,
  };
}

// 판매가 계산은 core 에 있어 shared 계약이 아니라 여기서 하한과 기준 월 정가를 건다.
const productCreateRequest = productCreateBody
  .refine(
    ({ list_price, discount_rate }) =>
      discount_rate === null ||
      salePrice(list_price, discount_rate) >= MIN_SALE_PRICE,
    { path: ["discount_rate"] },
  )
  .refine(
    ({ validity, discount_rate, base_monthly_price }) =>
      !needsBaseMonthlyPrice(validity.unit, discount_rate) ||
      base_monthly_price !== null,
    { path: ["base_monthly_price"] },
  );

const productUpdateRequest = productUpdateBody.refine(
  ({ pricing }) =>
    pricing === null ||
    pricing.discount_rate === null ||
    salePrice(pricing.list_price, pricing.discount_rate) >= MIN_SALE_PRICE,
  { path: ["pricing", "discount_rate"] },
);

const packageCreateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "패키지 상품을 등록하지 못했어요.",
  logLabel: "[admin/products/packages]",
});

const packageUpdateGuard = admin({
  permission: { key: "products", level: "edit" },
  unhandledMessage: "패키지 상품을 고치지 못했어요.",
  logLabel: "[admin/products/packages/id]",
});

const packageCreateRequest = packageCreateBody.refine(
  ({ price }) => price >= MIN_SALE_PRICE,
  { path: ["price"] },
);
const packageUpdateRequest = packageUpdateBody.refine(
  ({ price }) => price >= MIN_SALE_PRICE,
  { path: ["price"] },
);

// 고른 상품은 있어야 하고 묶음이 아니며 서비스가 같아야 한다.
// 상품 id 가 없는 구성은 이미 그렇게 저장된 서비스(storedWithoutProduct)만 남긴다.
async function componentsFit(
  db: SupabaseClient,
  components: PackageComponent[],
  storedWithoutProduct: Set<string>,
) {
  const ids = components.flatMap((component) => component.product_id ?? []);
  const [picked, bundles] = await Promise.all([
    db.from("products").select("id, program_key").in("id", ids),
    db.from("bundle_items").select("product_id").in("product_id", ids),
  ]);
  if (picked.error) throw new Error("products read failed");
  if (bundles.error) throw new Error("bundle_items read failed");
  const programKeys = new Map(
    (picked.data ?? []).map((product) => [product.id, product.program_key]),
  );
  const bundleIds = new Set(
    (bundles.data ?? []).map((item) => item.product_id),
  );
  return components.every((component) =>
    component.product_id === null
      ? storedWithoutProduct.has(component.program_key)
      : !bundleIds.has(component.product_id) &&
        programKeys.get(component.product_id) === component.program_key,
  );
}

const unfitComponents = [
  {
    path: "components",
    message: "구성 상품을 확인해 주세요. 단일 상품만 담을 수 있어요.",
  },
];

// 저장 함수가 읽는 값. 상태 셋은 단일 상품과 같은 두 칸으로 적는다.
function packageValues(body: PackageUpdate) {
  return {
    name: body.name,
    badge: body.summary,
    list_price: body.list_price,
    price: body.price,
    is_active: body.status !== "hidden",
    is_orderable: body.status === "selling",
    is_recommended: body.is_recommended,
    display_starts_on: body.display_starts_on,
    display_ends_on: body.display_ends_on,
    tenant_id: body.tenant_id,
  };
}

// 기간이 없는 구성은 횟수 이용권이라 유효 일수를 둔다(PRD-04#5.6).
function componentRow(component: PackageComponent) {
  return {
    component_product_id: component.product_id,
    program_key: component.program_key,
    duration_months: component.duration_months,
    session_quota: component.session_quota,
    validity_days:
      component.duration_months === null ? PASS_VALIDITY_DAYS : null,
    list_price: component.list_price,
  };
}

async function readPackage(db: SupabaseClient, id: string) {
  const [product, parts] = await Promise.all([
    db.from("products").select(PRODUCT_COLUMNS).eq("id", id).maybeSingle(),
    db
      .from("bundle_items")
      .select(COMPONENT_COLUMNS)
      .eq("product_id", id)
      .order("sort_order", { ascending: true })
      .order("program_key", { ascending: true }),
  ]);
  if (product.error || !product.data) throw new Error("products read failed");
  if (parts.error) throw new Error("bundle_items read failed");
  return {
    row: product.data,
    components: (parts.data ?? []).map(toComponent),
  };
}

// 다시 보낸 등록 요청이 만들어 둔 패키지와 같은 내용인지 본다.
function samePackage(
  saved: Awaited<ReturnType<typeof readPackage>>,
  body: PackageUpdate,
) {
  const values = packageValues(body);
  const sameValues = Object.entries(values).every(
    ([key, value]) => saved.row[key as keyof typeof values] === value,
  );
  return (
    sameValues &&
    saved.components.length === body.components.length &&
    body.components.every((component, index) => {
      const stored = saved.components[index];
      return (
        stored?.component_product_id === component.product_id &&
        stored.program_key === component.program_key &&
        stored.duration_months === component.duration_months &&
        stored.session_quota === component.session_quota &&
        stored.list_price === component.list_price
      );
    })
  );
}

const duplicateCategory = () =>
  new ProblemError(
    409,
    "이미 같은 이름의 카테고리가 있어요.",
    PRODUCT_ERROR.PRODUCT_CATEGORY_DUPLICATE,
  );

export const products = adminFactory
  .createApp()
  // GET /tenants: 노출 범위에서 고를 소속 목록이다.
  .get("/tenants", listGuard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("tenants")
      .select("id, code, name")
      .order("name", { ascending: true });
    if (error) throw new Error("tenants read failed");
    return c.json({ items: data ?? [] } satisfies TenantOptionList);
  })
  .all("/tenants", methodNotAllowed("GET"))
  // POST /packages { id, category_key, ..., components }: 패키지 상품을 만든다(PRD-04#5).
  //   상품 행과 구성은 fn_admin_save_package_product 한 트랜잭션이 쓴다.
  //   멱등: 자원 키는 화면이 만든 id 다. 같은 내용을 다시 보내면 만들어 둔 상품을 돌려주고, 다른 내용이면 409 PRODUCT_KEY_CONFLICT 다.
  //   돈, 이용횟수, 쿠폰을 바꾸지 않아 Idempotency-Key 헤더는 쓰지 않는다.
  .post(
    "/packages",
    packageCreateGuard,
    validate("json", packageCreateRequest),
    async (c) => {
      const body = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const [sibling, category, fit] = await Promise.all([
        db
          .from("products")
          .select("service_name, service_desc, service_sort_order")
          .eq("service_key", body.category_key),
        db
          .from("product_categories")
          .select("name, description")
          .eq("key", body.category_key)
          .limit(1),
        componentsFit(db, body.components, new Set()),
      ]);
      if (sibling.error) throw new Error("products read failed");
      if (category.error) throw new Error("product_categories read failed");
      const existing = sibling.data?.[0];
      const fresh = category.data?.[0];
      const serviceName = existing?.service_name ?? fresh?.name;
      if (serviceName === undefined) throw notFound("카테고리");
      if (!fit) return validationFailed(c, unfitComponents);

      const saved = await db.rpc("fn_admin_save_package_product", {
        p_id: body.id,
        p_create: true,
        p_values: {
          ...packageValues(body),
          service_key: body.category_key,
          service_name: serviceName,
          service_desc: existing
            ? existing.service_desc
            : (fresh?.description ?? null),
          service_sort_order: existing?.service_sort_order ?? null,
        },
        p_components: body.components.map(componentRow),
      });
      if (saved.error) throw new Error("package save failed");
      const made = await readPackage(db, body.id);
      if (!saved.data && !samePackage(made, body)) {
        throw new ProblemError(
          409,
          "이미 다른 내용으로 등록한 상품이에요. 목록에서 확인해 주세요.",
          PRODUCT_ERROR.PRODUCT_KEY_CONFLICT,
        );
      }
      return c.json(
        toAdminProduct(made.row, made.components) satisfies AdminProduct,
        201,
      );
    },
  )
  .all("/packages", methodNotAllowed("POST"))
  // PATCH /packages/:id { ..., components }: 패키지 상품과 구성을 고친다(PRD-01#11.2). 카테고리는 바꾸지 않는다.
  //   멱등: 자원 키는 상품 id 이고 값을 정하는 갱신이라 같은 요청을 다시 보내도 결과가 같다.
  //   동시에 고치면 저장 함수가 상품 행을 잠가 차례로 쓰고 나중 요청이 남는다.
  //   이미 판 주문은 산 때의 가격과 구성을 따로 갖고 있어 바뀌지 않는다(PRD-04#1.5).
  .patch(
    "/packages/:id",
    packageUpdateGuard,
    validate("param", productIdParams),
    validate("json", packageUpdateRequest),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const stored = await db
        .from("bundle_items")
        .select("program_key, component_product_id")
        .eq("product_id", id);
      if (stored.error) throw new Error("bundle_items read failed");
      const withoutProduct = new Set(
        (stored.data ?? []).flatMap((item) =>
          item.component_product_id === null ? [item.program_key] : [],
        ),
      );
      if (!(await componentsFit(db, body.components, withoutProduct))) {
        return validationFailed(c, unfitComponents);
      }
      const saved = await db.rpc("fn_admin_save_package_product", {
        p_id: id,
        p_create: false,
        p_values: packageValues(body),
        p_components: body.components.map(componentRow),
      });
      if (saved.error) throw new Error("package save failed");
      if (!saved.data) throw notFound("패키지 상품");
      const made = await readPackage(db, id);
      return c.json(
        toAdminProduct(made.row, made.components) satisfies AdminProduct,
      );
    },
  )
  .all("/packages/:id", methodNotAllowed("PATCH"))
  // GET /order: 이용신청 페이지 노출 순서 창의 내용(PRD-ORD.1). 창은 저장하는 사람만 쓰므로 edit 권한이다.
  //   서비스 목록에 보이는 상품(is_active, 추가 이용권 제외)만 이용신청 페이지와 같은 순서로 담는다.
  .get("/order", orderReadGuard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("products")
      .select("id, service_key, service_name, name, tenant_id")
      .eq("is_active", true)
      .eq("addon_only", false)
      .order("service_sort_order", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error("products read failed");
    const categories = new Map<string, OrderCategory>();
    for (const item of data ?? []) {
      const category: OrderCategory = categories.get(item.service_key) ?? {
        key: item.service_key,
        name: item.service_name,
        products: [],
      };
      category.products.push({
        id: item.id,
        name: item.name,
        tenant_id: item.tenant_id,
      });
      categories.set(item.service_key, category);
    }
    return c.json({
      categories: [...categories.values()],
    } satisfies ProductOrder);
  })
  // PUT /order { categories: [{ key, product_ids }] }: 카테고리 순서와 상품 순서를 한 번에 저장한다(PRD-ORD.2).
  //   멱등: 순서 전체를 정하는 PUT 이라 다시 보내도 결과가 같다. Idempotency-Key 헤더는 쓰지 않는다.
  //   동시성: fn_admin_save_product_order 가 advisory lock 을 잡고 보낸 목록을 지금 보이는 것과 비교한 뒤 쓴다.
  //   다르면 아무것도 쓰지 않고 409 다. 접속기록과 감사 기록은 두지 않는다(PRD:84, 상품 등록과 수정도 없다).
  .put(
    "/order",
    orderSaveGuard,
    validate("json", productOrderBody),
    async (c) => {
      const { categories } = c.req.valid("json");
      const saved = await c.var.supabaseAdmin.rpc(
        "fn_admin_save_product_order",
        { p_categories: categories },
      );
      if (saved.error) throw new Error("product order save failed");
      if (!saved.data) {
        throw new ProblemError(
          409,
          "다른 관리자가 상품을 바꿨어요. 순서 창을 다시 열어 주세요.",
          PRODUCT_ERROR.PRODUCT_ORDER_STALE,
        );
      }
      return c.body(null, 204);
    },
  )
  .all("/order", methodNotAllowed("GET", "PUT"))
  // GET /: 상품 목록과 카테고리 목록을 한 번에 돌려준다.
  //   카테고리는 상품의 service_key 마다 하나(첫 상품의 service_name, service_desc)이고, 그 뒤에 상품이 아직 없는 product_categories 행이 만든 순서로 붙는다.
  .get("/", listGuard, async (c) => {
    const db = c.var.supabaseAdmin;
    const [productRows, bundleRows, categoryRows] = await Promise.all([
      db
        .from("products")
        .select(PRODUCT_COLUMNS)
        .order("service_sort_order", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      db
        .from("bundle_items")
        .select(COMPONENT_COLUMNS)
        .order("sort_order", { ascending: true })
        .order("program_key", { ascending: true }),
      db
        .from("product_categories")
        .select("key, name, description")
        .order("created_at", { ascending: true }),
    ]);
    if (productRows.error) throw new Error("products read failed");
    if (bundleRows.error) throw new Error("bundle_items read failed");
    if (categoryRows.error) throw new Error("product_categories read failed");

    const components = new Map<string, ProductComponent[]>();
    for (const item of bundleRows.data ?? []) {
      const list = components.get(item.product_id) ?? [];
      list.push(toComponent(item));
      components.set(item.product_id, list);
    }
    const categories = new Map<
      string,
      { key: string; name: string; description: string | null }
    >();
    const items = (productRows.data ?? []).map((product) => {
      if (!categories.has(product.service_key)) {
        categories.set(product.service_key, {
          key: product.service_key,
          name: product.service_name,
          description: product.service_desc,
        });
      }
      return toAdminProduct(product, components.get(product.id) ?? []);
    });
    for (const category of categoryRows.data ?? []) {
      if (!categories.has(category.key)) {
        categories.set(category.key, category);
      }
    }
    return c.json({
      categories: [...categories.values()],
      items,
    } satisfies ProductList);
  })
  // POST / { id, category_key, name, ... }: 단일 상품을 만든다. 서비스 이름, 설명, 정렬값은 카테고리에서 서버가 붙인다.
  //   멱등: 자원 키는 화면이 만든 id 다(products 기본 키). 같은 내용을 다시 보내면 만들어 둔 상품을 돌려주고, 다른 내용이면 409 PRODUCT_KEY_CONFLICT 다.
  //   돈, 이용횟수, 쿠폰을 바꾸지 않아 Idempotency-Key 헤더는 쓰지 않는다.
  .post(
    "/",
    productCreateGuard,
    validate("json", productCreateRequest),
    async (c) => {
      const body = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const [sibling, category] = await Promise.all([
        db
          .from("products")
          .select(
            "service_name, service_desc, service_sort_order, sort_order, program_key",
          )
          .eq("service_key", body.category_key),
        db
          .from("product_categories")
          .select("name, description")
          .eq("key", body.category_key)
          .limit(1),
      ]);
      if (sibling.error) throw new Error("products read failed");
      if (category.error) throw new Error("product_categories read failed");
      const existing = sibling.data?.[0];
      const fresh = category.data?.[0];
      const serviceName = existing?.service_name ?? fresh?.name;
      if (serviceName === undefined) throw notFound("카테고리");
      // 결제 부여는 products.program_key 를 읽는다. 화면에는 고르는 칸이 없어 같은 카테고리 상품의 값을 잇고,
      // 하나로 정해지지 않으면 팔 수 있는 상태로 만들지 않는다(팔리면 이용권이 나가지 않는다).
      const programKeys = [
        ...new Set(
          (sibling.data ?? []).flatMap((item) => item.program_key ?? []),
        ),
      ];
      const programKey = programKeys.length === 1 ? programKeys[0] : null;
      if (programKey === null && body.status === "selling") {
        throw new ProblemError(
          409,
          "이 카테고리는 어느 서비스의 이용권인지 정해지지 않아 판매 중으로 등록할 수 없어요. 결제 마감이나 숨김으로 등록해 주세요.",
          PRODUCT_ERROR.PRODUCT_PROGRAM_UNKNOWN,
        );
      }

      // 새 상품은 그 카테고리 맨 뒤, 새 카테고리는 카테고리 순서 맨 뒤다(PRD-ORD.1). 순서는 저장 창에서 바꾼다.
      let categoryOrder = existing?.service_sort_order;
      if (categoryOrder === undefined) {
        const last = await db
          .from("products")
          .select("service_sort_order")
          .order("service_sort_order", { ascending: false })
          .limit(1);
        if (last.error) throw new Error("products read failed");
        categoryOrder = (last.data?.[0]?.service_sort_order ?? 0) + 1;
      }
      const sortOrder =
        Math.max(0, ...(sibling.data ?? []).map((item) => item.sort_order)) + 1;

      // 다시 보낸 요청이 만들어 둔 행과 같은지 비교하는 값이다.
      const content = {
        service_key: body.category_key,
        name: body.name,
        badge: body.summary ?? null,
        list_price: body.list_price,
        price: salePrice(body.list_price, body.discount_rate),
        is_active: body.status !== "hidden",
        is_orderable: body.status === "selling",
        is_recommended: body.is_recommended,
        display_starts_on: body.display_starts_on,
        display_ends_on: body.display_ends_on,
        tenant_id: body.tenant_id,
        ...termColumns(body.validity, body.session_quota),
        base_monthly_price: needsBaseMonthlyPrice(
          body.validity.unit,
          body.discount_rate,
        )
          ? body.base_monthly_price
          : null,
      };
      const { data, error } = await db
        .from("products")
        .insert({
          ...content,
          id: body.id,
          slug: body.id,
          service_name: serviceName,
          service_desc: existing
            ? existing.service_desc
            : (fresh?.description ?? null),
          service_sort_order: categoryOrder,
          sort_order: sortOrder,
          program_key: programKey,
        })
        .select(PRODUCT_COLUMNS)
        .single();
      if (error?.code === "23505") {
        const made = await db
          .from("products")
          .select(PRODUCT_COLUMNS)
          .eq("id", body.id)
          .maybeSingle();
        if (made.error || !made.data) throw new Error("products read failed");
        const row = made.data;
        const same = Object.entries(content).every(
          ([key, value]) => row[key as keyof typeof content] === value,
        );
        if (!same) {
          throw new ProblemError(
            409,
            "이미 다른 내용으로 등록한 상품이에요. 목록에서 확인해 주세요.",
            PRODUCT_ERROR.PRODUCT_KEY_CONFLICT,
          );
        }
        return c.json(toAdminProduct(row, []) satisfies AdminProduct, 201);
      }
      if (error) throw new Error("products insert failed");
      return c.json(toAdminProduct(data, []) satisfies AdminProduct, 201);
    },
  )
  .all("/", methodNotAllowed("GET", "POST"))
  // POST /categories { name, description? }: 새 카테고리를 product_categories 에 만든다. 키는 서버가 만든 uuid 다.
  //   이름이 products.service_name 이나 product_categories.name 과 같으면 409 PRODUCT_CATEGORY_DUPLICATE 다.
  //   멱등: 자원 키는 이름이다(product_categories.name 의 UNIQUE). 같은 이름으로 다시 보내면 409 로 막혀 두 행이 생기지 않는다.
  //   돈, 이용횟수, 쿠폰을 바꾸지 않아 Idempotency-Key 헤더는 쓰지 않는다(apps/api/_lib/hono/idempotency.ts 머리 주석).
  //   products 는 다른 표라 UNIQUE 로 막지 못해, 읽어 본 뒤 쓰는 사이의 경합은 product_categories 쪽 같은 이름만 막는다(상품 이름은 관리자 화면에서 바꾸지 않는다).
  .post(
    "/categories",
    categoryCreateGuard,
    validate("json", categoryCreateBody),
    async (c) => {
      const { name, description } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const [sameProductName, sameCategoryName] = await Promise.all([
        db
          .from("products")
          .select("service_name")
          .eq("service_name", name)
          .limit(1),
        db.from("product_categories").select("key").eq("name", name).limit(1),
      ]);
      if (sameProductName.error) throw new Error("products read failed");
      if (sameCategoryName.error) {
        throw new Error("product_categories read failed");
      }
      if (sameProductName.data?.length || sameCategoryName.data?.length) {
        throw duplicateCategory();
      }

      const { data, error } = await db
        .from("product_categories")
        .insert({ key: randomUUID(), name, description: description ?? null })
        .select("key, name, description")
        .single();
      if (error?.code === "23505") throw duplicateCategory();
      if (error) throw new Error("product_categories insert failed");
      return c.json(data satisfies ProductCategory, 201);
    },
  )
  .all("/categories", methodNotAllowed("POST"))
  // PATCH /categories/:key { description }: 카테고리 설명만 바꾼다(이름은 관리자 화면에서 바꾸지 않는다).
  //   키는 products.service_key 이거나 product_categories.key 라서 두 표에 같은 값을 쓴다.
  //   멱등: 두 쓰기가 같은 값을 정하는 갱신이라 한 쪽만 쓰고 끊겨도 같은 요청을 다시 보내면 두 표가 같은 값으로 모인다.
  //   설명을 보내지 않으면 설명을 비운다(null).
  .patch(
    "/categories/:key",
    categoryUpdateGuard,
    validate("param", categoryKeyParams),
    validate("json", categoryUpdateBody),
    async (c) => {
      const { key } = c.req.valid("param");
      const description = c.req.valid("json").description ?? null;
      const db = c.var.supabaseAdmin;
      const fromProducts = await db
        .from("products")
        .update({ service_desc: description })
        .eq("service_key", key)
        .select("service_name");
      if (fromProducts.error) throw new Error("products update failed");
      const fromCategories = await db
        .from("product_categories")
        .update({ description })
        .eq("key", key)
        .select("name");
      if (fromCategories.error) {
        throw new Error("product_categories update failed");
      }
      const name =
        fromProducts.data?.[0]?.service_name ?? fromCategories.data?.[0]?.name;
      if (name === undefined) throw notFound("카테고리");
      return c.json({ key, name, description } satisfies ProductCategory);
    },
  )
  .all("/categories/:key", methodNotAllowed("PATCH"))
  // PATCH /:id { name, summary, status, ..., pricing, terms }: 단일 상품을 고친다(PRD-03#2).
  //   멱등: 자원 키는 상품 id 이고 값을 정하는 갱신이라 같은 요청을 다시 보내도 결과가 같다. 동시에 고치면 나중 요청이 남는다.
  //   products 한 행만 쓴다. 주문과 이용권은 산 때의 조건을 따로 갖고 있어 고친 값은 그 뒤에 사는 사람에게만 쓴다(PRD-03#4.2).
  //   서비스 값(service_key, program_key, slug)은 쓰지 않는다.
  .patch(
    "/:id",
    productUpdateGuard,
    validate("param", productIdParams),
    validate("json", productUpdateRequest),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const { pricing, terms } = body;
      const stored = await db
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (stored.error) throw new Error("products read failed");
      const current = stored.data;
      if (!current) throw notFound("상품");
      const bundle = await db
        .from("bundle_items")
        .select("product_id")
        .eq("product_id", id)
        .limit(1);
      if (bundle.error) throw new Error("bundle_items read failed");
      if (bundle.data?.length) throw notFound("단일 상품");
      // 결제를 새로 여는 때만 막는다. 이미 판매 중인 상품의 다른 칸은 고칠 수 있다.
      const wasSelling = current.is_active && current.is_orderable;
      if (
        current.program_key === null &&
        body.status === "selling" &&
        !wasSelling
      ) {
        throw new ProblemError(
          409,
          "이 상품은 어느 서비스의 이용권인지 정해지지 않아 판매 중으로 바꿀 수 없어요. 결제 마감이나 숨김으로 저장해 주세요.",
          PRODUCT_ERROR.PRODUCT_PROGRAM_UNKNOWN,
        );
      }
      // 고친 뒤의 값이 장기이용 할인(월 입력 + 할인)인지 본다. 저장 값을 두는 가격은 판매가와 정상가 차이로 할인 여부를 안다.
      const unit =
        terms?.validity.unit ??
        (current.duration_months === null ? "day" : "month");
      const discount = pricing
        ? pricing.discount_rate
        : current.list_price - current.price || null;
      const longTerm = needsBaseMonthlyPrice(unit, discount);
      if (longTerm && body.base_monthly_price === null) {
        return validationFailed(c, [
          {
            path: "base_monthly_price",
            message: "기준 월 정가를 입력해 주세요.",
          },
        ]);
      }
      // 숨김에서 돌아온 상품은 그 카테고리 맨 뒤에 둔다(PRD-ORD.1). 숨김 상품의 순서는 저장 창이 손대지 않는다.
      let sortOrder: number | undefined;
      if (!current.is_active && body.status !== "hidden") {
        const last = await db
          .from("products")
          .select("sort_order")
          .eq("service_key", current.service_key)
          .order("sort_order", { ascending: false })
          .limit(1);
        if (last.error) throw new Error("products read failed");
        sortOrder = (last.data?.[0]?.sort_order ?? 0) + 1;
      }
      const updated = await db
        .from("products")
        .update({
          ...(sortOrder !== undefined && { sort_order: sortOrder }),
          ...(pricing && {
            list_price: pricing.list_price,
            price: salePrice(pricing.list_price, pricing.discount_rate),
          }),
          ...(terms && termColumns(terms.validity, terms.session_quota)),
          name: body.name,
          badge: body.summary,
          is_active: body.status !== "hidden",
          is_orderable: body.status === "selling",
          is_recommended: body.is_recommended,
          display_starts_on: body.display_starts_on,
          display_ends_on: body.display_ends_on,
          base_monthly_price: longTerm ? body.base_monthly_price : null,
          ...(body.tenant_id !== undefined && { tenant_id: body.tenant_id }),
        })
        .eq("id", id)
        .select(PRODUCT_COLUMNS)
        .maybeSingle();
      if (updated.error) throw new Error("products update failed");
      if (!updated.data) throw notFound("상품");
      return c.json(toAdminProduct(updated.data, []) satisfies AdminProduct);
    },
  )
  .all("/:id", methodNotAllowed("PATCH"));
