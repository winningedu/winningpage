// /api/admin/members 루트 경로. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/members", members) 로 붙인다.
// 하위 경로(/:id 와 그 아래)는 members-detail.ts 가 같은 /members 에 붙어 받는다.
//
// GET /api/admin/members
//
// 회원 목록(profiles 중 화면이 쓰는 열, 최신순)에 이용서비스(program_access 중 active 의 program_key 를 ", " 로 이은 값)와
// 소속 이름(tenants.name)을 얹어 돌려준다. 예전에는 브라우저가 세 표를 직접 읽었고 경계는 members 보기 권한이었다.
// 목록 화면이 회원 수만큼 쿼리하지 않도록 program_access 와 tenants 는 한 번씩만 읽는다.
// 응답 모양은 packages/shared/members/contract.ts 를 따른다. 목록의 연락처와 이메일은 가린다(A3).
//
// GET /api/admin/members/export: 같은 행의 원본. 다운로드 권한이 필요하고 download 기록을 남긴다(A5).

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type MembersList,
  type MembersSearch,
  membersExportQuery,
} from "@winning/shared/members/contract.js";
import type { readEffectivePermissions } from "#api/_lib/adminPermission.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { maskMember } from "#api/_lib/members/mask.js";
import { canViewTenantNames } from "#api/_lib/members/member.js";

type Profile = Record<string, unknown> & {
  id: string;
  tenant_id?: string | null;
};

const guard = admin({
  permission: { key: "members" },
  unhandledMessage: "회원 목록을 불러오지 못했습니다.",
  logLabel: "[admin/members]",
});

const exportGuard = admin({
  permission: { key: "members", level: "download" },
  unhandledMessage: "회원 목록을 내려받지 못했습니다.",
  logLabel: "[admin/members/export]",
  audit: { action: "download" },
});

// 화면의 열 설정(apps/web/src/pages/admin/configs/member.ts 의 columns)과 검색 안내(회원명, 아이디, 연락처 뒤 4자리)를 따른다.
// 전 회원을 한 응답에 보내므로 쓰지 않는 열은 싣지 않는다(Vercel 응답 상한 4.5MB).
const LIST_COLUMNS =
  "id, name, username, email, phone, landline, guardian_phone, member_type, member_category, birth_date, school_name, region, tenant_id, created_at";

/** 목록과 내려받기가 같이 거는 조건. or 는 PostgREST .or() 문자열이다. */
async function readFilter(
  supabase: SupabaseClient,
  { q, type }: { q?: string | undefined; type?: string | undefined },
  canViewTenants: boolean,
) {
  const keyword = q?.trim();
  if (!keyword) return { type, or: null };
  // 가린 값은 화면에 보이는 것만 찾는다. keywordOr 는 전화 열을 하나만 받아 나눠 부른다.
  const or = [
    keywordOr(keyword, { text: ["name"], phone: "phone" }),
    keywordOr(keyword, { text: ["username"], phone: "guardian_phone" }),
  ];
  if (canViewTenants) {
    const byName = keywordOr(keyword, { text: ["name"] }) as string;
    const found = await fetchAllRows<{ id: string }>((from, to) =>
      supabase
        .from("tenants")
        .select("id")
        .or(byName)
        .order("id")
        .range(from, to),
    );
    if (found.length > 0)
      or.push(`tenant_id.in.(${found.map((t) => t.id).join(",")})`);
  }
  return { type, or: or.join(",") };
}

function profileQuery(
  supabase: SupabaseClient,
  { type, or }: Awaited<ReturnType<typeof readFilter>>,
) {
  let query = supabase
    .from("profiles")
    .select(LIST_COLUMNS)
    .order("created_at", { ascending: false })
    .order("id");
  if (type) query = query.eq("member_type", type);
  if (or) query = query.or(or);
  return query;
}

/** 목록과 내려받기가 같이 쓰는 행(가리지 않은 원본). */
async function readMembers(
  supabase: SupabaseClient,
  userId: string,
  search: MembersSearch,
  effective?: ReturnType<typeof readEffectivePermissions>,
) {
  // tenants 보기 권한이 없으면 소속 이름은 null 이고 tenants 를 읽지 않는다.
  const canViewTenants = await canViewTenantNames(supabase, userId, effective);
  const filter = await readFilter(supabase, search, canViewTenants);
  const [profiles, access, tenants] = await Promise.all([
    fetchAllRows<Profile>((from, to) =>
      profileQuery(supabase, filter).range(from, to),
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("program_access")
        .select("id, program_key, access_status")
        .order("id")
        .order("program_key")
        .range(from, to),
    ),
    canViewTenants
      ? fetchAllRows((from, to) =>
          supabase
            .from("tenants")
            .select("id, name")
            .order("id")
            .range(from, to),
        )
      : Promise.resolve([]),
  ]);

  // active 만 이용 중이다(inactive, expired, suspended 는 뺀다).
  // 덩어리 사이에 행이 생기면 경계의 행이 두 번 온다(L9). 회원은 id, 이용서비스는 program_key 로 지운다.
  const servicesById = new Map<string, Set<string>>();
  for (const row of access) {
    if (row.access_status !== "active") continue;
    const services = servicesById.get(row.id) ?? new Set();
    servicesById.set(row.id, services.add(row.program_key));
  }
  const tenantNameById = new Map(
    tenants.map((t): [string, string] => [t.id, t.name]),
  );

  const unique = new Map(profiles.map((p) => [p.id, p])).values();

  return [...unique].map((row) => ({
    ...row,
    service_labels: [...(servicesById.get(row.id) ?? [])].join(", "),
    tenant_name: canViewTenants
      ? row.tenant_id
        ? (tenantNameById.get(row.tenant_id) ?? "")
        : ""
      : null,
  }));
}

export const members = adminFactory
  .createApp()
  .get("/", guard, validate("query", membersExportQuery), async (c) => {
    const items = await readMembers(
      c.var.supabaseAdmin,
      c.var.userId as string,
      c.req.valid("query"),
      c.var.effectivePermissions,
    );
    return c.json({ items: items.map(maskMember) } satisfies MembersList);
  })
  .all("/", methodNotAllowed("GET"))
  .get(
    "/export",
    exportGuard,
    validate("query", membersExportQuery),
    async (c) => {
      const items = await readMembers(
        c.var.supabaseAdmin,
        c.var.userId as string,
        c.req.valid("query"),
        c.var.effectivePermissions,
      );
      addAuditDetail(c, { rowCount: items.length });
      return c.json({ items } satisfies MembersList);
    },
  )
  .all("/export", methodNotAllowed("GET"));
