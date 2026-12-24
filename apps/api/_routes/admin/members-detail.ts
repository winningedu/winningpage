// /api/admin/members 아래 회원 상세 라우트. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/members", membersDetail) 로 붙인다.
// 루트 경로(GET /)는 members.ts 가 받고 여기는 /:id 와 그 아래만 맡는다. 요청 검증과 응답 모양은 packages/shared/members/detail.ts 를 따른다.
//
// GET, PATCH /:id: 회원 한 명(profiles 전체 열 + 소속 이름)을 읽고, 회원 구분과 보호자 연락처만 고친다.
//   예전에는 브라우저가 profiles 를 직접 읽고 고쳤고(profiles_admin_update_all), 화면이 쓰는 열은 이 둘뿐이었다.
//   서비스 롤은 RLS 를 우회하므로 쓰는 열을 여기서 둘로 못 박고, 다른 키는 400 으로 막는다(role 등 권한 열 보호).
//   소속(tenant_id)은 fn_admin_set_profile_tenant 전용이라 /:id/tenant 로 간다.
// PUT /:id/tenant: 소속 배정과 해제. profiles.tenant_id 는 트리거(WC070)가 직접 UPDATE 를 막아 fn_admin_set_profile_tenant 로만 바꾼다.
//   그 함수가 auth.uid() 로 members 수정 권한(WC072)을 보고 변경자를 남기므로, 서비스 롤이 아니라 관리자 본인 토큰 클라이언트로 부른다.
//   스쿨멘토의 학생은 소속만 비우면 학적이 옛 기관에 남아 막는다(「기타」로 옮기게 한다). 위닝은 소속 없음이 개인 회원이다.
// GET /:id/contact: 가리지 않은 연락처(본인과 연결된 상대). 조회 권한으로 주고 unmask 기록을 남긴다. 목록, 상세, 링크 응답은 연락처를 가린다.
// GET /:id/messages: 회원에게 간 알림톡과 문자 이력(최근 100건). 크론과 수동 발송이 같은 표(alimtalk_send_logs)에 남는다.
// POST /:id/messages/:logId/resend: 프리미엄 알림톡 실패 이력 한 건을 다시 보낸다(_lib/premium/notify.ts).
// GET /:id/orders: 회원이 학생으로 또는 학부모로 걸린 주문. user_id 는 결제한 학부모라 학생 상세가 비므로 두 축을 OR 로 건다.
//   id 는 .or() 필터 문자열에 들어가므로 uuid 검증을 통과한 값만 쓴다.
// GET /:id/refunds: 회원이 신청자(user_id) 또는 이용 학생으로 걸린 환불 신청(REV-02#9). 결제 내역 탭이 주문 아래에 보인다.
//   권한은 결제 내역과 같다. 환불 계좌는 환불 신청 메뉴 권한 몫이라 싣지 않는다.
// GET /:id/services: 회원의 이용권(program_access, id 가 회원 id 다). 상세 화면의 이용서비스 표가 쓴다.
// GET /:id/links: 회원에게 묶인 학부모, 학생(대기, 승인)과 상대 프로필. 학부모면 parent_id 쪽, 아니면 student_id 쪽을 본다.
//   상대 프로필은 한 번에 읽어 id 로 맞춘다(없으면 null).
// GET, POST /:id/consults: 관리자가 남기는 수기 상담 기록(member_consult_logs). 목록은 상담 일시 최신순으로 전부, 등록만 있고 수정, 삭제는 없다.
//   상담자는 운영팀(counselor_id null, counselor_name "운영팀") 또는 이름 있는 활성 멘토다. 멘토 이름은 저장하지 않고 읽을 때 profiles 에서 맞춘다
//   (탈퇴로 파기한 이름의 사본을 남기지 않는다). 이름을 못 찾으면 "탈퇴한 상담자"다. 익명화된 회원(is_active false)에는 등록을 막는다.
// GET /:id/consult-counselors: 상담자 후보(이름 있는 활성 멘토). 운영팀은 화면이 더한다.
// 권한: 메뉴 members. GET 은 view, 쓰기는 edit.

import type { SupabaseClient } from "@supabase/supabase-js";
import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import type { Tables } from "@winning/core/db/database.types.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  CONSULT_GONE_NAME,
  CONSULT_TEAM_NAME,
  type ConsultCounselors,
  type ConsultItem,
  type ConsultKind,
  type ConsultStatus,
  consultCreateBody,
  counselorLabel,
  type MemberConsults,
} from "@winning/shared/members/consult.js";
import type { MemberRow } from "@winning/shared/members/contract.js";
import {
  MEMBER_ERROR,
  MEMBER_MESSAGES_LIMIT,
  type MemberContact,
  type MemberLinks,
  type MemberMessages,
  type MemberOrders,
  type MemberRefunds,
  type MemberServices,
  memberIdParams,
  memberMessageParams,
  memberPatchBody,
  memberTenantBody,
} from "@winning/shared/members/detail.js";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { admin, userClient } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { maskMember } from "#api/_lib/members/mask.js";
import {
  canViewTenantNames,
  findMemberStub,
  memberNotFound,
  withTenantName,
} from "#api/_lib/members/member.js";
import { TIMEOUT_MESSAGE } from "#api/_lib/messaging/alimtalkSend.js";
import {
  canResend,
  resendPremiumNotification,
} from "#api/_lib/premium/notify.js";
import { siteConfig } from "#api/_lib/site.js";

type Counterpart = NonNullable<MemberLinks["items"][number]["profile"]>;

type ConsultLog = Pick<
  Tables<"member_consult_logs">,
  | "id"
  | "kind"
  | "status"
  | "consulted_at"
  | "content"
  | "counselor_id"
  | "counselor_name"
>;

const CONSULT_COLUMNS =
  "id, kind, status, consulted_at, content, counselor_id, counselor_name";

// 활성 회원: is_active 가 false 가 아닌 행. .neq("is_active", false) 는 NULL 행을 빼므로 or 로 건다.
const ACTIVE = "is_active.is.null,is_active.eq.true";

const counselorInvalid = () =>
  new ProblemError(
    400,
    "상담자를 다시 선택해 주세요.",
    MEMBER_ERROR.COUNSELOR_INVALID,
  );

/** 기록 한 건을 응답 모양으로. 멘토 이름(names)은 counselor_id 로 맞추고, 못 찾거나 비었으면 탈퇴한 상담자다. */
function toConsultItem(
  row: ConsultLog,
  names: Map<string, string>,
): ConsultItem {
  const mentorName = row.counselor_id ? names.get(row.counselor_id) : undefined;
  return {
    id: row.id,
    kind: row.kind as ConsultKind,
    status: row.status as ConsultStatus,
    consultedAt: new Date(row.consulted_at).toISOString(),
    content: row.content,
    counselorName: mentorName
      ? counselorLabel(mentorName)
      : row.counselor_id
        ? CONSULT_GONE_NAME
        : (row.counselor_name ?? CONSULT_GONE_NAME),
  };
}

/** 기록들의 멘토 이름을 한 번에 읽는다(id 는 한 번씩). 다듬은 이름이 빈 행은 넣지 않는다. */
async function counselorNames(
  db: SupabaseClient,
  rows: ConsultLog[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows.flatMap((row) => (row.counselor_id ? [row.counselor_id] : [])),
    ),
  ];
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const { data, error } = await db
    .from("profiles")
    .select("id, name")
    .in("id", ids);
  if (error) throw new Error("counselor profiles read failed");
  for (const row of data ?? []) {
    if (row.name?.trim()) names.set(row.id, row.name.trim());
  }
  return names;
}

/** 회원에게 묶인 상대와 그 프로필(가리지 않은 원본). */
async function readLinks(
  db: SupabaseClient,
  member: Awaited<ReturnType<typeof findMemberStub>>,
): Promise<MemberLinks["items"]> {
  const { id } = member;
  // 저장된 member_type 원본 기준이다(화면의 분류 보정은 쓰지 않는다).
  const isParent = member.member_type === "parent";
  const { data: links, error } = await db
    .from("parent_child_links")
    .select("id, parent_id, student_id, status")
    .eq(isParent ? "parent_id" : "student_id", id)
    .in("status", ["pending", "approved"]);
  if (error) throw new Error("parent_child_links read failed");

  const counterpartOf = (link: { parent_id: string; student_id: string }) =>
    isParent ? link.student_id : link.parent_id;
  const counterpartIds = (links ?? []).map(counterpartOf);
  const profiles = new Map<string, Counterpart>();
  if (counterpartIds.length > 0) {
    const { data, error: profileError } = await db
      .from("profiles")
      .select("id, name, email, phone")
      .in("id", counterpartIds);
    if (profileError) throw new Error("counterpart profiles read failed");
    for (const row of data ?? []) profiles.set(row.id, row);
  }

  return (links ?? []).map((link) => ({
    linkId: link.id,
    status: link.status,
    profile: profiles.get(counterpartOf(link)) ?? null,
  }));
}

// 다듬은 뒤 빈 문자열은 null 이다(화면이 비운 칸을 지운다는 뜻).
const cleaned = (value: string | null): string | null =>
  value?.trim() ? value.trim() : null;

const detailGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "회원 정보를 처리하지 못했습니다.",
  logLabel: "[admin/members/id]",
});
const contactGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "연락처를 불러오지 못했습니다.",
  logLabel: "[admin/members/id/contact]",
  audit: { action: "unmask" },
});
const tenantGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "소속을 바꾸지 못했습니다.",
  logLabel: "[admin/members/id/tenant]",
});
const messagesGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "발송 이력을 불러오지 못했습니다.",
  logLabel: "[admin/members/id/messages]",
});
const resendGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "알림톡을 다시 보내지 못했어요.",
  logLabel: "[admin/members/id/messages/resend]",
});
const ordersGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "주문을 불러오지 못했습니다.",
  logLabel: "[admin/members/id/orders]",
});
const servicesGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "이용권을 불러오지 못했습니다.",
  logLabel: "[admin/members/id/services]",
});
const linksGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "연결 관계를 불러오지 못했습니다.",
  logLabel: "[admin/members/id/links]",
});
const consultsGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "상담 기록을 처리하지 못했습니다.",
  logLabel: "[admin/members/id/consults]",
});
const counselorsGuard = admin({
  permission: { key: "members" },
  unhandledMessage: "상담자 목록을 불러오지 못했습니다.",
  logLabel: "[admin/members/id/consult-counselors]",
});

export const membersDetail = adminFactory
  .createApp()
  .get("/:id", detailGuard, validate("param", memberIdParams), async (c) => {
    const db = c.var.supabaseAdmin;
    const { id } = c.req.valid("param");
    const canViewTenants = await canViewTenantNames(
      db,
      c.var.userId as string,
      c.var.effectivePermissions,
    );

    const { data, error } = await db
      .from("profiles")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error("profile read failed");
    if (!data) throw memberNotFound();
    return c.json(
      maskMember(
        await withTenantName(db, data, canViewTenants),
      ) satisfies MemberRow,
    );
  })
  .patch(
    "/:id",
    detailGuard,
    validate("param", memberIdParams),
    validate("json", memberPatchBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const canViewTenants = await canViewTenantNames(
        db,
        c.var.userId as string,
        c.var.effectivePermissions,
      );
      const body = c.req.valid("json");
      const values: Record<string, string | null> = {};
      if (body.member_category !== undefined) {
        values.member_category = cleaned(body.member_category);
      }
      if (body.guardian_phone !== undefined) {
        values.guardian_phone = cleaned(body.guardian_phone);
      }

      const { data, error } = await db
        .from("profiles")
        .update(values)
        .eq("id", id)
        .select("*")
        .maybeSingle();
      if (error) throw new Error("profile update failed");
      if (!data) throw memberNotFound();
      return c.json(
        maskMember(
          await withTenantName(db, data, canViewTenants),
        ) satisfies MemberRow,
      );
    },
  )
  .all("/:id", methodNotAllowed("GET", "PATCH"))
  .get(
    "/:id/contact",
    contactGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const member = await findMemberStub(db, id);
      const [{ data, error }, links] = await allInOrder(
        db
          .from("profiles")
          .select("phone, email, landline, guardian_phone")
          .eq("id", id)
          .maybeSingle(),
        readLinks(db, member),
      );
      if (error) throw new Error("profile contact read failed");
      if (!data) throw memberNotFound();
      return c.json({
        phone: data.phone ?? null,
        email: data.email ?? null,
        landline: data.landline ?? null,
        guardian_phone: data.guardian_phone ?? null,
        links: links.map(({ linkId, profile }) => ({
          linkId,
          phone: profile?.phone ?? null,
          email: profile?.email ?? null,
        })),
      } satisfies MemberContact);
    },
  )
  .all("/:id/contact", methodNotAllowed("GET"))
  .put(
    "/:id/tenant",
    tenantGuard,
    validate("param", memberIdParams),
    validate("json", memberTenantBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const { tenantId } = c.req.valid("json");
      const member = await findMemberStub(db, id);
      // 쓰기 전에 조회해 둔다(쓴 뒤에 권한 조회가 실패해 500 이 되지 않게).
      const canViewTenants = await canViewTenantNames(
        db,
        c.var.userId as string,
        c.var.effectivePermissions,
      );

      const { features } = siteConfig();
      if (
        features.studentEnrollment &&
        features.catchAllTenant &&
        member.member_type === "student" &&
        tenantId === null
      ) {
        throw new ProblemError(
          400,
          "학생은 소속 없음으로 바꿀 수 없어요. 「기타」로 옮겨 주세요.",
          MEMBER_ERROR.STUDENT_TENANT_REQUIRED,
        );
      }

      const { error } = await userClient(c).rpc("fn_admin_set_profile_tenant", {
        p_profile_id: id,
        // 생성 타입이 인자를 string 으로 좁혀 두었지만 실제 시그니처는 nullable uuid 다(null 은 해제).
        p_tenant_id: tenantId as string,
      });
      if (error) {
        if (error.code === "23505") {
          throw new ProblemError(
            409,
            "이 기관에 같은 휴대폰 번호의 회원이 이미 있어요. 확인 후 다시 옮겨 주세요.",
            MEMBER_ERROR.PHONE_TAKEN,
          );
        }
        if (error.code === "WC100") {
          throw new ProblemError(
            409,
            "이 학생은 올해 학적이 다른 기관에 있어요. 학생 기관 이동 화면에서 옮겨 주세요.",
            MEMBER_ERROR.OTHER_TENANT_ENROLLMENT,
          );
        }
        if (error.code === "WC072") {
          throw new ProblemError(
            403,
            "회원 관리 수정 권한이 없습니다.",
            PROBLEM_CODE.FORBIDDEN,
          );
        }
        if (error.code === "WC196" || error.code === "WC197") {
          const problem = enrollmentRpcProblem(error);
          if (problem) throw problem;
        }
        if (error.message === "tenant_not_found") {
          throw new ProblemError(
            404,
            "기관을 찾을 수 없어요.",
            MEMBER_ERROR.TENANT_NOT_FOUND,
          );
        }
        throw new Error("set profile tenant failed");
      }

      const { data, error: readError } = await db
        .from("profiles")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (readError || !data) throw new Error("profile re-read failed");
      return c.json(
        maskMember(
          await withTenantName(db, data, canViewTenants),
        ) satisfies MemberRow,
      );
    },
  )
  .all("/:id/tenant", methodNotAllowed("PUT"))
  .get(
    "/:id/messages",
    messagesGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const [, { data, error }] = await allInOrder(
        findMemberStub(db, id),
        db
          .from("alimtalk_send_logs")
          .select(
            "id, template_key, channel, subject, message, status, provider_message, sent_at, dedupe_key",
          )
          .eq("profile_id", id)
          .order("sent_at", { ascending: false })
          .limit(MEMBER_MESSAGES_LIMIT),
      );
      if (error) throw new Error("alimtalk_send_logs read failed");
      const logs = data ?? [];
      const items = logs.map(({ dedupe_key, ...row }) => ({
        ...row,
        maybe_delivered: row.provider_message === TIMEOUT_MESSAGE,
        can_resend: canResend({ ...row, dedupe_key }, logs),
      }));
      return c.json({ items } satisfies MemberMessages);
    },
  )
  .all("/:id/messages", methodNotAllowed("GET"))
  .post(
    "/:id/messages/:logId/resend",
    resendGuard,
    validate("param", memberMessageParams),
    async (c) => {
      const { id, logId } = c.req.valid("param");
      const result = await resendPremiumNotification(
        c.var.supabaseAdmin,
        id,
        logId,
      );
      if (result === "not_found") {
        throw new ProblemError(
          404,
          "다시 보낼 수 있는 발송 이력이 없어요.",
          PROBLEM_CODE.NOT_FOUND,
        );
      }
      if (result === "not_allowed") {
        throw new ProblemError(
          409,
          "지금은 다시 보낼 수 없는 알림이에요.",
          MEMBER_ERROR.RESEND_NOT_ALLOWED,
        );
      }
      if (result === "no_template" || result === "no_phone") {
        throw new ProblemError(
          409,
          result === "no_phone"
            ? "휴대폰 번호가 없어 다시 보낼 수 없어요."
            : "알림톡 템플릿 코드가 아직 설정되지 않아 다시 보낼 수 없어요.",
          MEMBER_ERROR.RESEND_NOT_ALLOWED,
        );
      }
      if (result === "duplicate") {
        throw new ProblemError(
          409,
          "이미 다시 보낸 이력이에요. 최신 실패 이력에서 다시 보내 주세요.",
          MEMBER_ERROR.RESEND_NOT_ALLOWED,
        );
      }
      if (result === "failed") {
        throw new ProblemError(
          500,
          "알림톡을 다시 보내지 못했어요.",
          PROBLEM_CODE.INTERNAL_ERROR,
        );
      }
      return c.body(null, 204);
    },
  )
  .all("/:id/messages/:logId/resend", methodNotAllowed("POST"))
  .get(
    "/:id/orders",
    ordersGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const [, { data, error }] = await allInOrder(
        findMemberStub(db, id),
        db
          .from("orders")
          .select(
            "id, status, order_name, amount, list_amount, discount_amount, method, paid_at, created_at, student_profile_id, parent_profile_id",
          )
          .or(`student_profile_id.eq.${id},parent_profile_id.eq.${id}`)
          .order("created_at", { ascending: false }),
      );
      if (error) throw new Error("orders read failed");
      return c.json({ items: data ?? [] } satisfies MemberOrders);
    },
  )
  .all("/:id/orders", methodNotAllowed("GET"))
  .get(
    "/:id/refunds",
    ordersGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const [, { data, error }] = await allInOrder(
        findMemberStub(db, id),
        db
          .from("refund_requests")
          .select(
            "id, order_id, amount, reason, status, created_at, completed_at",
          )
          .or(`user_id.eq.${id},student_profile_id.eq.${id}`)
          .order("created_at", { ascending: false }),
      );
      if (error) throw new Error("refunds read failed");
      return c.json({ items: data ?? [] } satisfies MemberRefunds);
    },
  )
  .all("/:id/refunds", methodNotAllowed("GET"))
  .get(
    "/:id/services",
    servicesGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const [, { data, error }] = await allInOrder(
        findMemberStub(db, id),
        db
          .from("program_access")
          .select(
            "id, program_key, payment_status, access_status, paid_amount, starts_at, expires_at, access_started_at, access_expires_at",
          )
          .eq("id", id),
      );
      if (error) throw new Error("program_access read failed");
      return c.json({ items: data ?? [] } satisfies MemberServices);
    },
  )
  .all("/:id/services", methodNotAllowed("GET"))
  .get(
    "/:id/links",
    linksGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const member = await findMemberStub(db, id);

      const items = await readLinks(db, member);
      return c.json({
        items: items.map((item) => ({
          ...item,
          profile: item.profile && maskMember(item.profile),
        })),
      } satisfies MemberLinks);
    },
  )
  .all("/:id/links", methodNotAllowed("GET"))
  .get(
    "/:id/consults",
    consultsGuard,
    validate("param", memberIdParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const [, { data, error }] = await allInOrder(
        findMemberStub(db, id),
        db
          .from("member_consult_logs")
          .select(CONSULT_COLUMNS)
          .eq("member_id", id)
          .order("consulted_at", { ascending: false })
          .order("id", { ascending: false }),
      );
      if (error) throw new Error("member_consult_logs read failed");
      const rows = data ?? [];
      const names = await counselorNames(db, rows);
      return c.json({
        items: rows.map((row) => toConsultItem(row, names)),
      } satisfies MemberConsults);
    },
  )
  .post(
    "/:id/consults",
    consultsGuard,
    validate("param", memberIdParams),
    validate("json", consultCreateBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");

      // 회원 확인(404, 익명화 409)이 상담자 확인(400)보다 먼저다. 읽기는 함께 시작한다.
      const [member, counselor] = await allInOrder(
        db.from("profiles").select("id, is_active").eq("id", id).maybeSingle(),
        body.counselorId
          ? db
              .from("profiles")
              .select("id, name")
              .eq("id", body.counselorId)
              .eq("member_type", "mentor")
              .or(ACTIVE)
              .maybeSingle()
          : Promise.resolve(null),
      );
      if (member.error) throw new Error("profile read failed");
      if (!member.data) throw memberNotFound();
      if (member.data.is_active === false) {
        throw new ProblemError(
          409,
          "탈퇴한 회원이라 상담을 등록할 수 없습니다.",
          MEMBER_ERROR.MEMBER_INACTIVE,
        );
      }
      const names = new Map<string, string>();
      if (counselor) {
        if (counselor.error) throw new Error("counselor read failed");
        const name = counselor.data?.name?.trim();
        if (!counselor.data || !name) throw counselorInvalid();
        names.set(counselor.data.id, name);
      }

      const { data, error } = await db
        .from("member_consult_logs")
        .insert({
          member_id: id,
          kind: body.kind,
          counselor_id: body.counselorId,
          counselor_name: body.counselorId ? null : CONSULT_TEAM_NAME,
          status: body.status,
          consulted_at: body.consultedAt,
          content: body.content,
          created_by: c.var.userId as string,
        })
        .select(CONSULT_COLUMNS)
        .single();
      if (error) {
        // 확인과 쓰기 사이에 회원이나 상담자가 지워진 경우다. 제약 이름으로 가른다.
        if (error.code === "23503") {
          if (error.message.includes("member_consult_logs_member_id_fkey")) {
            throw memberNotFound();
          }
          if (error.message.includes("member_consult_logs_counselor_id_fkey")) {
            throw counselorInvalid();
          }
        }
        throw new Error("member_consult_logs insert failed");
      }
      return c.json(toConsultItem(data, names) satisfies ConsultItem, 201);
    },
  )
  .all("/:id/consults", methodNotAllowed("GET", "POST"))
  .get(
    "/:id/consult-counselors",
    counselorsGuard,
    validate("param", memberIdParams),
    async (c) => {
      const { data, error } = await c.var.supabaseAdmin
        .from("profiles")
        .select("id, name")
        .eq("member_type", "mentor")
        .or(ACTIVE)
        .order("name");
      if (error) throw new Error("mentor profiles read failed");
      return c.json({
        items: (data ?? []).flatMap((row) =>
          row.name?.trim() ? [{ id: row.id, name: row.name.trim() }] : [],
        ),
      } satisfies ConsultCounselors);
    },
  )
  .all("/:id/consult-counselors", methodNotAllowed("GET"));
