// Vercel 서버리스 함수: 학생 결제 요청(수강신청) 생성
//
// 학생은 여기서 결제를 하지 않는다. "요청"만 만들고, 학부모가 마이페이지에서
// fn_respond_enrollment 로 수락(+쿠폰 적용)해야 실제 결제로 이어진다
// (sql/68, 69_payment_flow_hardening.sql, StudentEnrollmentRequest.jsx 상단 주석).
//
// 신뢰 경계, body 의 parentProfileId, 금액류 필드는 전부 무시한다. 학부모는
// parent_child_links(status='approved') 로 서버가 다시 조회하고, 금액은
// products 재조회로 재계산한다(아래 3), 4), api/create-order.js 의 서버
// 재계산 패턴을 그대로 이식했다. 클라이언트가 무엇을 보내든 위조 이득이 없다.
//
// 필요 환경변수:
//   WINNING_SUPABASE_URL / SUPABASE_URL / VITE_SUPABASE_URL
//   SUPABASE_SECRET_KEY
//
// 수량 계약: body.items[] 는 { id, quantity? } 이고 quantity 는 정수(생략 시 1)다.
// 추가 이용권(products.addon_only)만 1~10 을 허용하고 일반 상품은 1 고정이다.
// 같은 상품 id 를 두 번 보내면 거부한다. 여기서의 검증은 UX 용 선제 거부이고
// 정본은 fn_request_enrollment 의 WC067(살아있는 부여 없음)과 WC068(수량 위반)이다.

import crypto from "node:crypto";
import type { z } from "zod";
import {
  ADDON_MAX_QUANTITY,
  REQUEST_ENROLLMENT_CODE,
  requestEnrollmentBody,
  type requestEnrollmentResponse,
} from "../../../shared/payment/request-enrollment.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import {
  methodNotAllowed,
  ProblemError,
  qaBlocked,
} from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import {
  isQaAccount,
  QA_ACCOUNT_RESTRICTED_CODE,
} from "../../_lib/qaAccount.js";
import type { createSupabaseAdmin } from "../../_lib/supabaseAdmin.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

type SupabaseAdmin = ReturnType<typeof createSupabaseAdmin>;

// products 테이블에서 조회한 행 중 이 라우트가 실제로 읽는 필드만 담는다.
interface ProductRecord {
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

interface RequestedItem {
  id: string;
  quantity: unknown;
}

const CODE = REQUEST_ENROLLMENT_CODE;

const FAILED_MESSAGE = "결제요청에 실패했습니다.";
const INVALID_QUANTITY_MESSAGE = "결제 수량이 올바르지 않습니다.";
const NO_LINKED_PARENT_MESSAGE =
  "연결된 학부모가 없어 결제를 요청할 수 없습니다.";

function clean(value: unknown) {
  return String(value || "").trim();
}

function buildOrderName(products: ProductRecord[]) {
  if (products.length === 0) return "위닝에듀 서비스";
  const first = products[0]?.name || "위닝에듀 서비스";
  return products.length === 1 ? first : `${first} 외 ${products.length - 1}건`;
}

const failed = (status: number, message = FAILED_MESSAGE) =>
  new ProblemError(status, message, CODE.ENROLLMENT_REQUEST_FAILED);

// 돈이 바뀌는 쓰기는 아니지만 결제 요청(주문)을 만들고 학부모에게 알림이 가므로 멱등 키를 건다(소유자 결정 S3, B4).
// 같은 키 재요청은 첫 응답을 돌려줘 주문이 둘 생기지 않는다. 열린 요청 중복은 DB 함수(WC043)가 둘째 줄로 막는다.
// 학부모 연결 재조회. 본문의 parentProfileId 는 신뢰하지 않고 받지도 않는다.
async function findLinkedParent(
  supabaseAdmin: SupabaseAdmin,
  studentId: string,
) {
  const { data: link, error: linkError } = await supabaseAdmin
    .from("parent_child_links")
    .select("parent_id")
    .eq("student_id", studentId)
    .eq("status", "approved")
    .limit(1)
    .maybeSingle();

  if (linkError) {
    console.error("parent_child_links 조회 오류:", linkError);
    throw failed(500);
  }
  if (!link?.parent_id) {
    throw new ProblemError(
      409,
      NO_LINKED_PARENT_MESSAGE,
      CODE.NO_LINKED_PARENT,
    );
  }

  // 연결된 학부모 이름 조회(QA F2, 2026-08-27). 완료 화면에 표시만 하는 부가 정보라 조회가 실패해도 본 요청을 막지 않고 null 로 내려보낸다.
  const { data: parentProfile } = await supabaseAdmin
    .from("profiles")
    .select("name")
    .eq("id", link.parent_id)
    .maybeSingle();
  return { id: link.parent_id, name: parentProfile?.name ?? null };
}

const guard = user({
  unhandledMessage: FAILED_MESSAGE,
  logLabel: "request-enrollment",
});

export const requestEnrollment = userFactory
  .createApp()
  .post(
    "/",
    guard,
    idempotency(),
    validate("json", requestEnrollmentBody),
    async (c) => {
      const { supabaseAdmin, user: me } = c.var;
      const studentId = me.id;
      const customerEmail = me.email ?? null;
      // 본인 결제는 이 주문으로 토스 결제창까지 간다. 결제 확정(confirm-payment)이 시간대를 요구하므로 주문을 만들기 전에 먼저 막는다.
      if (c.req.valid("json").selfPurchase === true && !c.var.timeZone) {
        throw new TimeZoneRequiredError();
      }
      const rawItems = c.req.valid("json").items ?? [];

      const requested = rawItems
        .map(
          (item): RequestedItem => ({
            id: clean(item.id),
            quantity: item.quantity ?? 1,
          }),
        )
        .filter((item) => item.id);
      if (requested.length === 0) {
        throw new ProblemError(
          400,
          "선택된 상품이 없습니다.",
          CODE.NO_ITEMS_SELECTED,
        );
      }
      if (requested.some((item) => !Number.isInteger(item.quantity))) {
        throw new ProblemError(
          400,
          INVALID_QUANTITY_MESSAGE,
          CODE.INVALID_QUANTITY,
        );
      }
      const productIds = [...new Set(requested.map((item) => item.id))];
      if (productIds.length !== requested.length) {
        throw new ProblemError(
          400,
          "중복된 상품이 포함되어 있습니다.",
          CODE.DUPLICATE_PRODUCT,
        );
      }
      const quantityById = new Map<string, number>(
        requested.map((item) => [item.id, item.quantity as number]),
      );

      // QA 계정은 결제 요청을 만들 수 없다. 만들면 실제 학부모에게 결제 요청이 간다.
      if (await isQaAccount(supabaseAdmin, studentId)) {
        throw qaBlocked(QA_ACCOUNT_RESTRICTED_CODE);
      }

      // 회원유형 확인. api/_routes/account/lookup-child.ts 의 회원유형 검사 패턴과 같다.
      const { data: profile, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("member_type")
        .eq("id", studentId)
        .maybeSingle();

      if (profileError) {
        console.error("profiles 조회 오류:", profileError);
        throw failed(500);
      }
      if (profile?.member_type !== "student") {
        throw new ProblemError(
          403,
          "학생 회원만 이용할 수 있습니다.",
          CODE.STUDENT_ONLY,
        );
      }

      // 본인 결제 주문은 학부모가 없다. 쿠폰도 붙지 않는다. 나이 확인은 fn_request_enrollment 가 주문을 만들며 한다.
      const selfPurchase = c.req.valid("json").selfPurchase === true;
      const parent = selfPurchase
        ? null
        : await findLinkedParent(supabaseAdmin, studentId);

      // 상품 조회(서버 신뢰 가격). is_orderable 은 셀프서브 결제 카탈로그 전용 게이트다.
      // is_active(판매 중)와 별개로 학생 수강신청 흐름에서 제외할 상품을 막는다.
      const { data: products, error: productError } = await supabaseAdmin
        .from("products")
        .select(
          "id, slug, service_key, name, list_price, price, is_active, is_orderable, addon_only, program_key",
        )
        .in("id", productIds)
        .eq("is_active", true)
        .eq("is_orderable", true);

      if (productError) {
        console.error("products 조회 오류:", productError);
        throw new ProblemError(
          500,
          "상품 정보를 불러오지 못했습니다.",
          CODE.PRODUCTS_LOAD_FAILED,
        );
      }
      if (!products || products.length !== productIds.length) {
        throw new ProblemError(
          400,
          "판매 중이 아닌 상품이 포함되어 있습니다.",
          CODE.PRODUCT_NOT_ORDERABLE,
        );
      }

      const quantityOf = (p: ProductRecord) => quantityById.get(p.id) ?? 1;
      const validQuantity = (p: ProductRecord) =>
        p.addon_only
          ? quantityOf(p) >= 1 && quantityOf(p) <= ADDON_MAX_QUANTITY
          : quantityOf(p) === 1;
      if (!products.every(validQuantity)) {
        throw new ProblemError(
          400,
          INVALID_QUANTITY_MESSAGE,
          CODE.INVALID_QUANTITY,
        );
      }

      const listTotal = products.reduce(
        (s, p) => s + Number(p.list_price || p.price || 0) * quantityOf(p),
        0,
      );
      const subtotal = products.reduce(
        (s, p) => s + Number(p.price || 0) * quantityOf(p),
        0,
      );

      const orderId = `order_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      const orderName = buildOrderName(products);

      // fn_request_enrollment 호출. 쿠폰 인자는 없다(쿠폰은 학부모 수락 단계에서 fn_respond_enrollment 가 적용한다, 사용자 확정).
      const { data: rows, error: rpcError } = await supabaseAdmin.rpc(
        "fn_request_enrollment",
        {
          p_order_id: orderId,
          p_student_profile_id: studentId,
          // 본인 결제는 null 이다. 타입 생성기는 함수 인자의 null 허용을 표현하지 못한다.
          p_parent_profile_id: (parent?.id ?? null) as string,
          p_customer_email: customerEmail,
          p_order_name: orderName,
          p_items: products.map((p) => ({
            product_id: p.id,
            product_slug: p.slug,
            service_key: p.service_key,
            name: p.name,
            list_price: Number(p.list_price || p.price || 0),
            price: Number(p.price || 0),
            quantity: quantityOf(p),
          })),
          p_list_amount: listTotal,
          p_subtotal: subtotal,
        },
      );

      if (rpcError) {
        // DB 에러 원문을 클라이언트에 흘리지 않는다. errcode 로만 매핑한다.
        if (rpcError.code === "WC043") {
          throw new ProblemError(
            409,
            "이미 처리 중인 결제 요청이 있습니다.",
            CODE.DUPLICATE_OPEN_REQUEST,
          );
        }
        if (rpcError.code === "WC042") {
          throw new ProblemError(
            409,
            NO_LINKED_PARENT_MESSAGE,
            CODE.NO_LINKED_PARENT,
          );
        }
        if (rpcError.code === "WC001") {
          throw new ProblemError(
            400,
            "결제 금액이 올바르지 않습니다.",
            CODE.INVALID_AMOUNT,
          );
        }
        if (rpcError.code === "WC044") {
          throw new ProblemError(
            403,
            "만 14세 미만이거나 생년월일이 없으면 본인 명의로 결제할 수 없어요.",
            CODE.STUDENT_AGE_NOT_ELIGIBLE,
          );
        }
        if (rpcError.code === "WC067") {
          throw new ProblemError(
            409,
            "추가 이용권은 이용 중인 서비스가 있어야 구매할 수 있습니다.",
            CODE.ADDON_REQUIRES_LIVE_GRANT,
          );
        }
        if (rpcError.code === "WC068") {
          throw new ProblemError(
            400,
            INVALID_QUANTITY_MESSAGE,
            CODE.INVALID_QUANTITY,
          );
        }
        // WC064~066 은 org 한정 상품(부산캠퍼스 특가 등) 검증 게이트다. 정본은 DB 함수이고 UI 단에서 이미 막혀 있어 개별 문구 없이 범용 오류로 표면화한다.
        if (
          rpcError.code === "WC064" ||
          rpcError.code === "WC065" ||
          rpcError.code === "WC066"
        ) {
          throw failed(409);
        }
        console.error("fn_request_enrollment 오류:", rpcError);
        throw failed(500);
      }

      const row = rows?.[0] ?? {};
      const amount = Number(row.amount ?? 0);
      if (!amount) {
        console.error("fn_request_enrollment 응답에 amount 없음:", rows);
        throw failed(500);
      }

      return c.json({
        orderId: row.order_id ?? orderId,
        orderName,
        listAmount: listTotal,
        discountAmount: Number(row.discount_amount ?? 0),
        amount,
        parentName: parent?.name ?? null,
      } satisfies z.output<typeof requestEnrollmentResponse>);
    },
  )
  .all("/", methodNotAllowed("POST"));
