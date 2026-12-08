// GET /api/checkout/order-contract?orderId=
// Authorization: Bearer <access_token>
//
// 결제 완료 화면과 주문 상세가 같은 블록으로 보여 주는 계약 내용(상품명, 결제 금액과 시각, 이용 기간, 결제자 이름, 동의한 결제 약관 버전). 계약은 shared/checkout/order-contract.ts 다.
// 읽기 권한은 /api/checkout/order 와 같다: 주문과 상품은 호출자 토큰의 클라이언트로 읽어 orders, order_items RLS 가 정한다. 주문이 없거나 안 보이면 같은 404 다.
// 주문이 보인 뒤에만 관리자 클라이언트로 읽는 값은 호출자의 RLS 로는 읽을 수 없는 것들이고, 모두 이 주문 id 나 이 주문의 결제자로 좁힌다.
//   program_access_grants: 권한 수혜자(학생) 본인만 읽을 수 있어 학부모가 볼 수 없다. 이 주문의 회수되지 않은 기록만 읽는다.
//   profiles: 본인 행만 읽을 수 있어 학생이 학부모 결제자 이름을 볼 수 없다. 결제자(orders.user_id)의 이름만 읽는다.
//   user_term_agreements, terms: 결제자의 동의 기록이다. 결제 시각 이전에 동의한 결제 약관(payment_terms) 중 가장 늦은 한 건이다. 이후 판이 바뀌어 비활성이 된 약관도 동의한 판 그대로 읽는다.
//     본문(content)도 그 판의 것을 싣는다. 계약 내용의 약관 링크는 최신 판이 아니라 이 본문을 보여 준다(사용자 결정 2026-12-07).
// 결제자가 아닌 학생에게는 결제 금액을 주지 않는다(학생 화면 금액 비표시 정책이 그대로다).
// 읽기만 하므로 Idempotency-Key 를 받지 않는다.
//
//   200 { orderId, productNames, paidAmount, paidAt, usagePeriod, payerName, terms }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   404 ORDER_NOT_FOUND   405 METHOD_NOT_ALLOWED   500

import type { z } from "zod";
import { CHECKOUT_CODE } from "../../../shared/checkout/codes.js";
import {
  orderContractQuery,
  type orderContractResponse,
} from "../../../shared/checkout/order-contract.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

interface GrantPeriod {
  starts_at: string;
  expires_at: string | null;
}

interface AgreedTerms {
  terms: { version: string; title: string; content: string | null } | null;
}

// 호출 때마다 결제 약관 이름 하나를 가리킨다(user_term_agreements 가 가리키는 terms 행의 code).
const PAYMENT_TERMS_CODE = "payment_terms";

const guard = user({
  unhandledMessage: "계약 내용을 불러오지 못했습니다.",
  logLabel: "checkout/order-contract",
  headers: { "Cache-Control": "no-store" },
});

// 가장 이른 시작과 가장 늦은 끝. 끝이 없는 기록이 하나라도 있으면 끝은 없다.
function usagePeriodOf(grants: GrantPeriod[]) {
  const [first, ...rest] = grants;
  if (!first) return null;
  let startsAt = first.starts_at;
  let expiresAt = first.expires_at;
  for (const grant of rest) {
    if (grant.starts_at < startsAt) startsAt = grant.starts_at;
    if (expiresAt !== null) {
      expiresAt =
        grant.expires_at === null || grant.expires_at > expiresAt
          ? grant.expires_at
          : expiresAt;
    }
  }
  return { startsAt, expiresAt };
}

export const orderContract = userFactory
  .createApp()
  .get("/", guard, validate("query", orderContractQuery), async (c) => {
    const { orderId } = c.req.valid("query");
    const me = c.var.user.id;
    const db = createSupabaseUserClient(c.var.token);

    const { data: order, error } = await db
      .from("orders")
      .select("id, user_id, student_profile_id, status, amount, paid_at")
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) {
      throw new ProblemError(
        404,
        "결제 요청을 찾을 수 없습니다.",
        CHECKOUT_CODE.ORDER_NOT_FOUND,
      );
    }

    const admin = c.var.supabaseAdmin;
    let agreements = admin
      .from("user_term_agreements")
      .select("agreed_at, terms!inner(version, title, content)")
      .eq("user_id", order.user_id)
      .eq("agreed", true)
      .eq("terms.code", PAYMENT_TERMS_CODE);
    // 결제 시각 이후의 동의는 이 결제에 쓰인 판이 아니다.
    if (order.paid_at) agreements = agreements.lte("agreed_at", order.paid_at);

    const [items, payer, grants, agreement] = await Promise.all([
      db.from("order_items").select("name").eq("order_id", orderId),
      admin
        .from("profiles")
        .select("name")
        .eq("id", order.user_id)
        .maybeSingle(),
      admin
        .from("program_access_grants")
        .select("starts_at, expires_at")
        .eq("order_id", orderId)
        .is("revoked_at", null),
      agreements
        .order("agreed_at", { ascending: false })
        .limit(1)
        .overrideTypes<AgreedTerms[], { merge: false }>(),
    ]);
    if (items.error) throw items.error;
    if (payer.error) throw payer.error;
    if (grants.error) throw grants.error;
    if (agreement.error) throw agreement.error;

    // 결제자가 아닌 학생에게는 금액을 보이지 않는다.
    const hideAmount = me === order.student_profile_id && me !== order.user_id;
    const terms = agreement.data?.[0]?.terms ?? null;

    return c.json({
      orderId,
      productNames: (items.data ?? []).map((item) => item.name),
      paidAmount: order.paid_at && !hideAmount ? order.amount : null,
      paidAt: order.paid_at,
      usagePeriod: usagePeriodOf((grants.data ?? []) as GrantPeriod[]),
      payerName: payer.data?.name ?? null,
      terms,
    } satisfies z.output<typeof orderContractResponse>);
  })
  .all("/", methodNotAllowed("GET"));
