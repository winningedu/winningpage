// /api/admin/coupons 아래 쿠폰 관리 라우트. 관리자 앱(api/_routes/admin/app.ts)이 .route("/coupons", coupons) 로 붙인다.
// 핸들러는 경로 바로 뒤에 인라인으로 쓰고, 요청 검증과 응답 모양은 shared/coupon/contract.ts 를 따른다.
// 경로마다 메서드 뒤에 .all(path, methodNotAllowed(...)) 를 단다. 글자 그대로인 /user-search, /scope-options 는 /:id 보다 먼저 등록한다.
// 권한: 메뉴 coupons. GET 은 view, 쓰기는 edit. user-search 는 발급 흐름에서만 불러 edit 다.
// 예전 화면도 쿠폰에 소속 범위를 두지 않았다(RLS 는 is_admin 뿐). 그래서 id 읽기와 수정은 소속으로 거르지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { maskTeacherPhone } from "#api/_lib/accessLog/describe.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import {
  GRANT_ERRORS,
  REVOKE_ERRORS,
  throwRpcError,
  VOID_ERRORS,
} from "#api/_lib/coupon/rpcError.js";
import { throwCouponSaveError } from "#api/_lib/coupon/saveError.js";
import { attachStudentNames, attachUsers } from "#api/_lib/coupon/users.js";
import { admin, userClient } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { allInOrder } from "#core/concurrency/allInOrder.js";
import {
  COUPON_ERROR,
  COUPON_HISTORY_LIMIT,
  COUPON_SCAN_LIMIT,
  COUPON_USER_SEARCH_LIMIT,
  type CouponCode,
  type CouponCodeList,
  type CouponDetail,
  type CouponList,
  type CouponRow,
  type CouponSaveValues,
  type CouponScopeOptions,
  couponIdParams,
  couponSaveBody,
  type GrantList,
  type GrantResult,
  type GroupSearch,
  grantBody,
  type RedemptionList,
  type RedemptionResult,
  reasonBody,
  rowIdParams,
  type UserSearch,
  userSearchQuery,
} from "#shared/coupon/contract.js";

// 새 가입 쿠폰은 옛 6개월 설정(일수와 제한 없음이 모두 빈 값)을 고를 수 없다(CPN-03#7.8).
function setsExpiry(body: CouponSaveValues) {
  return body.valid_days != null || body.no_expiry === true;
}

function expiryRequired() {
  return new ProblemError(
    422,
    "가입 쿠폰은 사용 기한을 일수나 제한 없음으로 정해야 해요.",
    COUPON_ERROR.COUPON_CHECK_FAILED,
  );
}

/** 검색어를 or 필터의 ilike 패턴으로 바꾼다. 남는 글자가 없으면 빈 문자열이다. */
function searchPattern(raw: string) {
  // PostgREST 의 or 필터는 콤마, 괄호로 절을 구분한다. 검색어에 그 문자가 있으면 필터 문법이 깨지므로 걷어낸다.
  const q = raw.replace(/[,()*"\\]/g, "").trim();
  // ilike 의 기본 이스케이프 문자는 백슬래시다. 위에서 백슬래시를 걷었으므로 %, _ 만 이스케이프하면 된다.
  return q && `%${q.replace(/[%_]/g, "\\$&")}%`;
}

/** 대상을 정한 쿠폰에 화면이 보일 소속(소속코드, 이름)이나 고객(이름, 가린 전화번호)을 싣는다. */
async function withTarget(
  db: SupabaseClient,
  tenantsDb: SupabaseClient,
  coupon: CouponRow,
) {
  if (coupon.target_type === "group") {
    // 목록의 소속 선택지처럼 tenants RLS 가 보이는 범위를 정한다.
    const { data, error } = await tenantsDb
      .from("tenants")
      .select("id, code, name")
      .in("id", coupon.target_tenant_ids ?? []);
    if (error) throw new Error("tenants read failed");
    return { ...coupon, target_groups: data ?? [] };
  }
  if (coupon.target_type === "customer") {
    const target = await db
      .from("coupon_target_users")
      .select("user_id")
      .eq("coupon_id", coupon.id)
      .maybeSingle();
    if (target.error) throw new Error("coupon target read failed");
    if (!target.data) return { ...coupon, target_customer: null };
    const profile = await db
      .from("profiles")
      .select("id, name, phone")
      .eq("id", target.data.user_id)
      .maybeSingle();
    if (profile.error) throw new Error("coupon target profile read failed");
    return {
      ...coupon,
      target_customer: profile.data
        ? { ...profile.data, phone: maskTeacherPhone(profile.data.phone) }
        : null,
    };
  }
  return coupon;
}

/** 없는 쿠폰이면 404 NOT_FOUND 를 던진다. */
async function assertCouponExists(
  db: SupabaseClient,
  couponId: string,
): Promise<void> {
  const coupon = await db
    .from("coupons")
    .select("id")
    .eq("id", couponId)
    .maybeSingle();
  if (coupon.error) throw new Error("coupon read failed");
  if (!coupon.data) throw notFound("쿠폰");
}

const couponGuard = admin({
  permission: { key: "coupons" },
  unhandledMessage: "쿠폰을 처리하지 못했어요.",
  logLabel: "[admin/coupons]",
});
const userSearchGuard = admin({
  permission: { key: "coupons", level: "edit" },
  unhandledMessage: "사용자를 검색하지 못했어요.",
  logLabel: "[admin/coupons/user-search]",
});
const groupSearchGuard = admin({
  permission: { key: "coupons", level: "edit" },
  unhandledMessage: "그룹을 검색하지 못했어요.",
  logLabel: "[admin/coupons/group-search]",
});
const couponByIdGuard = admin({
  permission: { key: "coupons" },
  unhandledMessage: "쿠폰을 처리하지 못했어요.",
  logLabel: "[admin/coupons/id]",
});
const endGuard = admin({
  permission: { key: "coupons" },
  // 기존 쿠폰을 끝내는 일이라 등록이 아니라 수정으로 남긴다.
  audit: { action: "update" },
  unhandledMessage: "쿠폰을 종료하지 못했습니다.",
  logLabel: "[admin/coupons/id/end]",
});
const grantsGuard = admin({
  permission: { key: "coupons" },
  unhandledMessage: "쿠폰 발급을 처리하지 못했어요.",
  logLabel: "[admin/coupons/grants]",
});
const redemptionsGuard = admin({
  permission: { key: "coupons" },
  unhandledMessage: "쿠폰 사용 이력을 불러오지 못했어요.",
  logLabel: "[admin/coupons/redemptions]",
});
const codesGuard = admin({
  permission: { key: "coupons" },
  unhandledMessage: "쿠폰 코드를 불러오지 못했어요.",
  logLabel: "[admin/coupons/codes]",
});
const revokeGuard = admin({
  permission: { key: "coupons" },
  // 기존 발급 행을 바꾸는 일이라 등록이 아니라 수정으로 남긴다.
  audit: { action: "update" },
  unhandledMessage: "쿠폰 발급을 회수하지 못했어요.",
  logLabel: "[admin/coupons/grants/[id]/revoke]",
});
const voidGuard = admin({
  permission: { key: "coupons" },
  // 기존 사용 이력을 바꾸는 일이라 등록이 아니라 수정으로 남긴다.
  audit: { action: "update" },
  unhandledMessage: "쿠폰 사용 이력을 취소하지 못했어요.",
  logLabel: "[admin/coupons/redemptions/[id]/void]",
});

export const coupons = adminFactory
  .createApp()
  // GET /: 쿠폰 목록과 화면이 함께 쓰는 곁가지(사용 통계, 발급된 쿠폰 id, 소속 선택지)를 한 번에 돌려준다.
  //   곁가지는 각자 실패해도 목록은 살려야 해서 그 필드만 null 로 열화시킨다.
  //   소속은 관리자 토큰 클라이언트로 읽어 tenants RLS 가 보이는 범위를 정하게 둔다.
  .get("/", couponGuard, async (c) => {
    const db = c.var.supabaseAdmin;
    const [couponRows, redemptions, grants, tenants] = await Promise.all([
      db.from("coupons").select("*").order("slug", { ascending: true }),
      db
        .from("coupon_redemptions")
        .select("coupon_id, voided_at")
        .limit(COUPON_SCAN_LIMIT),
      db
        .from("coupon_grants")
        .select("coupon_id")
        .is("revoked_at", null)
        .limit(COUPON_SCAN_LIMIT),
      userClient(c).from("tenants").select("id, name").order("name"),
    ]);
    if (couponRows.error) throw new Error("coupons read failed");

    let redemptionStats: CouponList["redemptionStats"] = null;
    if (redemptions.error) {
      console.warn("쿠폰 사용 통계 조회 실패:", redemptions.error.message);
    } else {
      const byCoupon: Record<string, { active: number; total: number }> = {};
      for (const row of redemptions.data ?? []) {
        const stat = byCoupon[row.coupon_id] ?? { active: 0, total: 0 };
        stat.total += 1;
        if (row.voided_at === null) stat.active += 1;
        byCoupon[row.coupon_id] = stat;
      }
      redemptionStats = {
        byCoupon,
        truncated: (redemptions.data ?? []).length >= COUPON_SCAN_LIMIT,
      };
    }

    let grantedCouponIds: string[] | null = null;
    if (grants.error) {
      console.warn("쿠폰 발급 여부 조회 실패:", grants.error.message);
    } else {
      grantedCouponIds = [
        ...new Set((grants.data ?? []).map((row) => row.coupon_id)),
      ];
    }

    if (tenants.error) {
      console.warn("소속 목록 조회 실패:", tenants.error.message);
    }

    return c.json({
      items: couponRows.data ?? [],
      redemptionStats,
      grantedCouponIds,
      tenants: tenants.error ? null : (tenants.data ?? []),
    } satisfies CouponList);
  })
  // POST /: 쿠폰 등록. 제약 위반은 throwCouponSaveError 가 409, 422 로 바꾼다.
  .post(
    "/",
    couponGuard,
    idempotency(),
    validate("json", couponSaveBody),
    async (c) => {
      const body = c.req.valid("json");
      if (body.grant_on_signup && !setsExpiry(body)) throw expiryRequired();
      const { data, error } = await c.var.supabaseAdmin
        .from("coupons")
        .insert(body)
        .select("*")
        .single();
      if (error) throwCouponSaveError(error);
      return c.json(data satisfies CouponRow, 201);
    },
  )
  .all("/", methodNotAllowed("GET", "POST"))
  // GET /user-search?q=<1..100자>: 특정 고객 검색(CPN-02-1). 학생만이 아니라 전체 프로필에서 이메일이나 이름으로 20건까지 찾는다.
  //   전화번호는 가운데를 가려 보낸다. 조회는 admin() 가드가 접속기록으로 남긴다.
  .get(
    "/user-search",
    userSearchGuard,
    validate("query", userSearchQuery),
    async (c) => {
      const pattern = searchPattern(c.req.valid("query").q);
      if (!pattern) return c.json({ items: [] } satisfies UserSearch);

      const { data, error } = await c.var.supabaseAdmin
        .from("profiles")
        .select("id, name, phone")
        .or(`email.ilike.${pattern},name.ilike.${pattern}`)
        .limit(COUPON_USER_SEARCH_LIMIT);
      if (error) throw new Error("profiles search failed");

      return c.json({
        items: (data ?? []).map(({ id, name, phone }) => ({
          id,
          name,
          phone: maskTeacherPhone(phone),
        })),
      } satisfies UserSearch);
    },
  )
  .all("/user-search", methodNotAllowed("GET"))
  // GET /scope-options: 적용 범위와 적용 제외 상품에서 고를 카테고리와 상품(CPN-02#7, #8).
  //   카테고리는 상품 관리(GET /api/admin/products)와 같이 상품의 service_key 마다 하나이고, 상품이 없는 product_categories 행이 뒤에 붙는다.
  .get("/scope-options", couponGuard, async (c) => {
    const db = c.var.supabaseAdmin;
    const [productRows, categoryRows] = await Promise.all([
      db
        .from("products")
        .select("id, name, service_key, service_name")
        .order("service_sort_order", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      db
        .from("product_categories")
        .select("key, name")
        .order("created_at", { ascending: true }),
    ]);
    if (productRows.error) throw new Error("products read failed");
    if (categoryRows.error) throw new Error("product_categories read failed");

    const categories = new Map<string, string>();
    for (const row of productRows.data ?? []) {
      if (!categories.has(row.service_key)) {
        categories.set(row.service_key, row.service_name);
      }
    }
    for (const row of categoryRows.data ?? []) {
      if (!categories.has(row.key)) categories.set(row.key, row.name);
    }
    return c.json({
      categories: [...categories].map(([key, name]) => ({ key, name })),
      products: (productRows.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        categoryName: row.service_name,
      })),
    } satisfies CouponScopeOptions);
  })
  .all("/scope-options", methodNotAllowed("GET"))
  // GET /group-search?q=<1..100자>: 특정 그룹 검색(CPN-02-1). 소속코드나 기관 이름으로 20곳까지 찾는다.
  .get(
    "/group-search",
    groupSearchGuard,
    validate("query", userSearchQuery),
    async (c) => {
      const pattern = searchPattern(c.req.valid("query").q);
      if (!pattern) return c.json({ items: [] } satisfies GroupSearch);

      const { data, error } = await userClient(c)
        .from("tenants")
        .select("id, code, name")
        .or(`code.ilike.${pattern},name.ilike.${pattern}`)
        .order("code")
        .limit(COUPON_USER_SEARCH_LIMIT);
      if (error) throw new Error("tenants search failed");

      return c.json({ items: data ?? [] } satisfies GroupSearch);
    },
  )
  .all("/group-search", methodNotAllowed("GET"))
  // GET /:id: 쿠폰 한 건. PATCH /:id: 같은 본문으로 전체 수정. 없는 id 는 404 NOT_FOUND, uuid 가 아니면 400.
  .get(
    "/:id",
    couponByIdGuard,
    validate("param", couponIdParams),
    async (c) => {
      const { data, error } = await c.var.supabaseAdmin
        .from("coupons")
        .select("*")
        .eq("id", c.req.valid("param").id)
        .maybeSingle();
      if (error) throw new Error("coupon read failed");
      if (!data) throw notFound("쿠폰");
      const detail = await withTarget(c.var.supabaseAdmin, userClient(c), data);
      return c.json(detail satisfies CouponDetail);
    },
  )
  .patch(
    "/:id",
    couponByIdGuard,
    validate("param", couponIdParams),
    validate("json", couponSaveBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.var.supabaseAdmin;
      const body = c.req.valid("json");
      let update = db
        .from("coupons")
        .update(body)
        .eq("id", id)
        .is("ended_at", null);
      // 임시저장은 임시저장 중인 행만 고친다. 등록한 쿠폰이 임시저장으로 되돌아가지 않는다.
      // 코드 발행 쿠폰(무작위, 기관 공용)은 등록도 임시저장 중인 행만 받는다. 코드는 등록할 때 한 번만 만든다(CPN-05#1, CPN-05#5).
      const draftOnly = body.is_draft === true || body.code_shape != null;
      if (draftOnly) update = update.eq("is_draft", true);
      // 옛 설정으로 남는 가입 쿠폰 수정은 새로 옛 설정이 되지 않는 행만 고친다.
      const needsExpiry = body.grant_on_signup && !setsExpiry(body);
      if (needsExpiry) {
        // 기한 칸을 보내지 않으면 DB 값이 남아, 이미 가입 쿠폰이거나 기한이 있는 행이면 된다.
        update =
          body.valid_days === undefined && body.no_expiry === undefined
            ? update.or(
                "grant_on_signup.is.true,valid_days.not.is.null,no_expiry.is.true",
              )
            : update
                .eq("grant_on_signup", true)
                .is("valid_days", null)
                .eq("no_expiry", false);
      }
      const { data, error } = await update.select("*").maybeSingle();
      if (error) throwCouponSaveError(error);
      if (data) return c.json(data satisfies CouponRow);

      // 바뀐 행이 없으면 없는 쿠폰, 종료한 쿠폰, 이미 등록한 쿠폰 가운데 하나다.
      const current = await db
        .from("coupons")
        .select("ended_at, is_draft")
        .eq("id", id)
        .maybeSingle();
      if (current.error) throw new Error("coupon read failed");
      if (!current.data) throw notFound("쿠폰");
      if (draftOnly && !current.data.ended_at && !current.data.is_draft) {
        throw new ProblemError(
          409,
          "임시저장 중인 쿠폰이 아닙니다.",
          COUPON_ERROR.COUPON_NOT_DRAFT,
        );
      }
      if (needsExpiry && !current.data.ended_at) throw expiryRequired();
      throw new ProblemError(
        409,
        "종료한 쿠폰은 수정할 수 없습니다.",
        COUPON_ERROR.COUPON_ENDED,
      );
    },
  )
  .all("/:id", methodNotAllowed("GET", "PATCH"))
  // POST /:id/end: 종료하기(CPN-01#14). 되돌리지 않는다. 쿠폰 id 와 "종료" 상태가 멱등 키라 ended_at 이 빈 행만
  //   조건부로 바꾸고, 이미 종료한 쿠폰은 처음 종료 시각 그대로 돌려준다. 임시저장 쿠폰은 409 COUPON_DRAFT.
  .post("/:id/end", endGuard, validate("param", couponIdParams), async (c) => {
    const { id } = c.req.valid("param");
    const db = c.var.supabaseAdmin;
    const ended = await db
      .from("coupons")
      .update({ ended_at: new Date().toISOString(), is_active: false })
      .eq("id", id)
      .eq("is_draft", false)
      .is("ended_at", null)
      .select("*")
      .maybeSingle();
    if (ended.error) throw new Error("coupon end failed");
    if (ended.data) return c.json(ended.data satisfies CouponRow);

    const { data, error } = await db
      .from("coupons")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error("coupon read failed");
    if (!data) throw notFound("쿠폰");
    if (data.is_draft) {
      throw new ProblemError(
        409,
        "임시저장한 쿠폰은 종료할 수 없습니다.",
        COUPON_ERROR.COUPON_DRAFT,
      );
    }
    return c.json(data satisfies CouponRow);
  })
  .all("/:id/end", methodNotAllowed("POST"))
  // GET /:id/grants: 쿠폰의 발급 이력(최근 200건)에 사용자 이름과 이메일을 붙여 { items } 로 돌려준다.
  // POST /:id/grants { userId }: fn_grant_coupon 으로 발급한다. 이미 살아 있는 발급이 있으면 그 행을 그대로 돌려준다
  //   (부분 유니크 인덱스로 멱등). 함수가 auth.uid() 로 is_admin() 을 확인하므로 관리자 토큰 클라이언트로 부른다(service_role 은 uid 가 null).
  .get(
    "/:id/grants",
    grantsGuard,
    validate("param", couponIdParams),
    async (c) => {
      const couponId = c.req.valid("param").id;
      const db = c.var.supabaseAdmin;
      const [, { data, error }] = await allInOrder(
        assertCouponExists(db, couponId),
        db
          .from("coupon_grants")
          .select("*")
          .eq("coupon_id", couponId)
          .order("granted_at", { ascending: false })
          .limit(COUPON_HISTORY_LIMIT),
      );
      if (error) throw new Error("coupon grants read failed");

      return c.json({
        items: await attachUsers(db, data ?? []),
      } satisfies GrantList);
    },
  )
  .post(
    "/:id/grants",
    grantsGuard,
    idempotency(),
    validate("param", couponIdParams),
    validate("json", grantBody),
    async (c) => {
      const couponId = c.req.valid("param").id;
      await assertCouponExists(c.var.supabaseAdmin, couponId);

      const { data, error } = await userClient(c).rpc("fn_grant_coupon", {
        p_coupon_id: couponId,
        p_user_id: c.req.valid("json").userId,
      });
      if (error) throwRpcError(error, GRANT_ERRORS);
      return c.json(data satisfies GrantResult);
    },
  )
  .all("/:id/grants", methodNotAllowed("GET", "POST"))
  // GET /:id/redemptions: 쿠폰의 사용 이력(최근 200건)에 사용자 이름과 이메일을 붙여 { items } 로 돌려준다. 없는 쿠폰은 404.
  .get(
    "/:id/redemptions",
    redemptionsGuard,
    validate("param", couponIdParams),
    async (c) => {
      const couponId = c.req.valid("param").id;
      const db = c.var.supabaseAdmin;
      const [, { data, error }] = await allInOrder(
        assertCouponExists(db, couponId),
        db
          .from("coupon_redemptions")
          .select("*")
          .eq("coupon_id", couponId)
          .order("created_at", { ascending: false })
          .limit(COUPON_HISTORY_LIMIT),
      );
      if (error) throw new Error("coupon redemptions read failed");

      return c.json({
        items: await attachStudentNames(db, await attachUsers(db, data ?? [])),
      } satisfies RedemptionList);
    },
  )
  .all("/:id/redemptions", methodNotAllowed("GET"))
  // GET /:id/codes: 무작위 코드 쿠폰이 만든 코드 전부를 { items } 로 돌려준다. 없는 쿠폰은 404.
  //   코드 수는 총 발행 수량(10000 이하)까지라 PostgREST 한 번의 행 한도를 넘길 수 있어 나눠 읽는다.
  .get(
    "/:id/codes",
    codesGuard,
    validate("param", couponIdParams),
    async (c) => {
      const couponId = c.req.valid("param").id;
      const db = c.var.supabaseAdmin;
      await assertCouponExists(db, couponId);
      const items = await fetchAllRows<CouponCode>((from, to) =>
        db
          .from("coupon_codes")
          .select("code")
          .eq("coupon_id", couponId)
          .order("code")
          .range(from, to),
      );

      return c.json({ items } satisfies CouponCodeList);
    },
  )
  .all("/:id/codes", methodNotAllowed("GET"))
  // POST /grants/:id/revoke { reason?: string }: 발급 한 건을 회수한다. 이미 회수된 발급은 409 GRANT_ALREADY_REVOKED, 없으면 404.
  //   fn_revoke_coupon_grant 가 auth.uid() 로 is_admin() 을 확인하므로 관리자 토큰 클라이언트로 부른다.
  //   회수는 revoked_at 이 비었을 때만 바뀌는 조건부 갱신이라 다시 불러도 두 번 회수되지 않는다.
  //   검증 순서는 본문, 경로 id 다(validate() 의 body, query 순서).
  .post(
    "/grants/:id/revoke",
    revokeGuard,
    idempotency(),
    validate("json", reasonBody),
    validate("param", rowIdParams),
    async (c) => {
      const grantId = c.req.valid("param").id;
      const target = await c.var.supabaseAdmin
        .from("coupon_grants")
        .select("id")
        .eq("id", grantId)
        .maybeSingle();
      if (target.error) throw new Error("coupon_grants read failed");
      if (!target.data) throw notFound("발급");

      // p_reason 은 선택 인자라 값이 없으면 키를 뺀다.
      const trimmed = c.req.valid("json").reason?.trim();
      const { data, error } = await userClient(c).rpc(
        "fn_revoke_coupon_grant",
        { p_grant_id: grantId, ...(trimmed ? { p_reason: trimmed } : {}) },
      );
      if (error) throwRpcError(error, REVOKE_ERRORS);
      return c.json(data satisfies GrantResult);
    },
  )
  .all("/grants/:id/revoke", methodNotAllowed("POST"))
  // POST /redemptions/:id/void { reason?: string }: 사용 이력 한 건을 취소해 주문의 쿠폰 사용을 되돌린다.
  //   이미 취소된 이력은 409 REDEMPTION_ALREADY_VOIDED, 없으면 404. 함수와 조건부 갱신은 회수와 같다.
  .post(
    "/redemptions/:id/void",
    voidGuard,
    idempotency(),
    validate("json", reasonBody),
    validate("param", rowIdParams),
    async (c) => {
      const redemptionId = c.req.valid("param").id;
      const target = await c.var.supabaseAdmin
        .from("coupon_redemptions")
        .select("id")
        .eq("id", redemptionId)
        .maybeSingle();
      if (target.error) throw new Error("coupon_redemptions read failed");
      if (!target.data) throw notFound("사용 이력");

      // p_reason 은 선택 인자라 값이 없으면 키를 뺀다.
      const trimmed = c.req.valid("json").reason?.trim();
      const { data, error } = await userClient(c).rpc(
        "fn_void_coupon_redemption",
        {
          p_redemption_id: redemptionId,
          ...(trimmed ? { p_reason: trimmed } : {}),
        },
      );
      if (error) throwRpcError(error, VOID_ERRORS);
      return c.json(data satisfies RedemptionResult);
    },
  )
  .all("/redemptions/:id/void", methodNotAllowed("POST"));
