// 역할별 콘솔 메뉴 정의(스펙 1.4, 1.5). 담임은 adminOnly 항목을 보지 않는다.

export interface MenuItem {
  label: string;
  to: string;
  adminOnly?: boolean;
  /** 프리미엄 기관의 담임만 쓰는 항목. 라우트가 다른 역할을 모두 거절한다. */
  premiumHomeroomOnly?: boolean;
  /** 프리미엄 기관의 담임(프리미엄 컨설턴트)은 열 수 없는 항목. */
  hiddenForPremiumHomeroom?: boolean;
  /** 담임이 열면 이동시키지 않고 권한 없음 화면을 보이는 항목. */
  noPermissionView?: boolean;
  /** 승인 대기 건수 배지를 붙이는 항목. */
  badge?: boolean;
  /** 이름 앞에 기관 유형(학교, 학원 등)이 붙는 항목. */
  orgTypePrefix?: boolean;
}

export interface MenuGroup {
  label: string;
  adminOnly?: boolean;
  /** 본사 대행 중에는 숨긴다(결정 48). */
  hiddenForProxy?: boolean;
  items: MenuItem[];
}

export const CONSOLE_BASE = "/teacher";

const menuGroups: MenuGroup[] = [
  {
    label: "개요",
    items: [{ label: "대시보드", to: CONSOLE_BASE }],
  },
  {
    label: "학생 데이터",
    items: [
      { label: "학생 관리", to: `${CONSOLE_BASE}/students` },
      { label: "이용현황", to: `${CONSOLE_BASE}/enrollment`, adminOnly: true },
      { label: "서비스별 현황표", to: `${CONSOLE_BASE}/service-status` },
    ],
  },
  {
    label: "지도와 상담",
    items: [
      { label: "개인종합코칭", to: `${CONSOLE_BASE}/coaching` },
      { label: "입시 상담코칭", to: `${CONSOLE_BASE}/admission-coaching` },
      {
        label: "자료함",
        to: `${CONSOLE_BASE}/materials`,
        premiumHomeroomOnly: true,
      },
    ],
  },
  {
    label: "학생 등록과 배치",
    items: [
      {
        label: "학생불러오기-일괄설정",
        to: `${CONSOLE_BASE}/import`,
        adminOnly: true,
        noPermissionView: true,
      },
      {
        label: "미배정 목록",
        to: `${CONSOLE_BASE}/unassigned`,
        hiddenForPremiumHomeroom: true,
      },
      {
        label: "학생조회-변경-이력",
        to: `${CONSOLE_BASE}/student-history`,
        badge: true,
        hiddenForPremiumHomeroom: true,
      },
    ],
  },
  {
    label: "기관 관리",
    adminOnly: true,
    items: [
      { label: "선생님 정보 입력관리", to: `${CONSOLE_BASE}/teachers` },
      { label: "선생님 엑셀 일괄업로드", to: `${CONSOLE_BASE}/teachers/excel` },
      { label: "선생님 계정 관리", to: `${CONSOLE_BASE}/accounts` },
      {
        label: "정보",
        to: `${CONSOLE_BASE}/org-info`,
        orgTypePrefix: true,
      },
    ],
  },
  {
    label: "마이페이지(내 정보 및 설정)",
    hiddenForProxy: true,
    items: [{ label: "마이페이지", to: `${CONSOLE_BASE}/my` }],
  },
];

/** 프리미엄 기관은 첫 화면이 학생 목록이라 대시보드 항목이 없다. */
export function menuFor(kind: string, isPremium: boolean): MenuGroup[] {
  const isAdminMenu = usesAdminMenu(kind);
  const proxy = kind === "hq_proxy";
  return menuGroups
    .filter(
      (g) => (isAdminMenu || !g.adminOnly) && !(proxy && g.hiddenForProxy),
    )
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) =>
          canOpen(i, kind, isPremium) && !(isPremium && i.to === CONSOLE_BASE),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

/** 관리자 메뉴가 필요한 역할이면 true(school_admin, hq_proxy). */
function usesAdminMenu(kind: string): boolean {
  return kind !== "homeroom";
}

const allItems: MenuItem[] = menuGroups.flatMap((g) =>
  g.items.map((i) => ({
    ...i,
    adminOnly: i.adminOnly || g.adminOnly === true,
  })),
);

/** 경로에 맞는 항목. /teacher 는 정확히 일치, 나머지는 가장 긴 접두사. */
export function findMenuItem(pathname: string): MenuItem | null {
  let best: MenuItem | null = null;
  for (const item of allItems) {
    const hit =
      item.to === CONSOLE_BASE
        ? pathname === CONSOLE_BASE
        : pathname === item.to || pathname.startsWith(`${item.to}/`);
    if (hit && (!best || item.to.length > best.to.length)) best = item;
  }
  return best;
}

/** 화면에 보이는 항목 이름. 기관 유형이 붙는 항목은 유형을 읽기 전에는 이름을 그리지 않는다. */
export function menuLabel(item: MenuItem, orgType: string): string {
  if (!item.orgTypePrefix) return item.label;
  return orgType ? `${orgType} ${item.label}` : "";
}

/** 이 역할이 열 수 있는 화면인지. 담임은 관리자 전용, 본사 대행은 마이페이지를 열 수 없다. */
export function canOpen(
  item: MenuItem,
  kind: string,
  isPremium: boolean,
): boolean {
  if (item.premiumHomeroomOnly) return isPremium && kind === "homeroom";
  if (item.hiddenForPremiumHomeroom && isPremium && kind === "homeroom") {
    return false;
  }
  if (item.adminOnly && !usesAdminMenu(kind)) return false;
  if (kind === "hq_proxy" && item.to === `${CONSOLE_BASE}/my`) return false;
  return true;
}
