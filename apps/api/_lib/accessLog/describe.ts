// 접근 로그 한 줄을 본사 화면 항목(구분, 메뉴 이름, 내용, 가린 전화번호)으로 풀어 준다(사 #170, 교 #66).
// 순수 함수만 둔다. 읽기와 가림은 apps/api/_routes/admin/access-logs.ts 가 한다.

import type { AccessLogKind } from "@winning/shared/access-log/contract.js";

export interface AccessLogContentInput {
  action: string;
  resourceKey: string;
  rowCount: number | null;
  meta: Record<string, unknown> | null;
}

/** 관리자 계정, 권한 행의 id 를 읽을 수 있는 이름으로 바꾸는 표. 없는 id 는 원문을 낸다. */
export interface AccessLogNames {
  roles: ReadonlyMap<string, string>;
  menus: ReadonlyMap<string, string>;
  profiles: ReadonlyMap<string, string>;
}

// before, after 의 값 하나. scalar 는 열 값, permission 은 메뉴 권한 항목이라 한쪽에 없으면 "미지정"이다.
interface AdminField {
  label: string;
  value: string;
  kind: "scalar" | "permission";
}

const KIND_LABELS: Record<AccessLogKind, string> = {
  view: "조회",
  unmask: "마스킹 해제",
  edit: "수정",
  create: "등록",
  delete: "삭제",
  export: "출력",
  proxy: "대행",
  studentEntry: "학생 계정 진입",
};

export function kindLabel(kind: AccessLogKind): string {
  return KIND_LABELS[kind];
}

// admin_access_logs_action_check 와 1:1. 구분 필터가 동작 목록으로 바뀔 때 쓴다.
const ACCESS_LOG_ACTIONS = [
  "download",
  "unmask",
  "view",
  "report_view",
  "update",
  "export",
  "account_issue",
  "account_reissue",
  "account_status",
  "account_delete",
  "password_set",
  "teacher_import",
  "proxy_start",
  "proxy_end",
  "settings_change",
  "member_purge",
  "create",
  "delete",
  "premium_designate",
  "premium_release",
  "premium_end_date",
  "premium_contract_parent",
  "premium_consent",
  "premium_material_upload",
  "student_entry_start",
  "student_entry_end",
];

// 프리미엄 동작은 구분만으로는 무엇을 했는지 알 수 없어 '내용' 칸에 이름을 붙인다.
const PREMIUM_ACTION_LABELS: Record<string, string> = {
  premium_designate: "지정",
  premium_release: "지정 해제",
  premium_end_date: "종료일 수정",
  premium_contract_parent: "계약 학부모 변경",
  premium_consent: "동의 기록 변경",
  premium_material_upload: "자료 업로드",
  student_entry_start: "학생 계정 진입 시작",
  student_entry_end: "학생 계정 진입 종료",
};

/** admin_access_logs.action 을 구분으로 묶는다. 모르는 동작은 조회로 본다. */
export function kindOf(action: string): AccessLogKind {
  if (action === "unmask") return "unmask";
  if (action === "export" || action === "download") return "export";
  if (action.startsWith("proxy_")) return "proxy";
  if (action.startsWith("student_entry_")) return "studentEntry";
  if (
    action === "create" ||
    action === "premium_designate" ||
    action === "premium_material_upload"
  ) {
    return "create";
  }
  if (action === "delete") return "delete";
  if (
    action === "update" ||
    action === "settings_change" ||
    action === "password_set" ||
    action === "teacher_import" ||
    action === "member_purge" ||
    action.startsWith("premium_") ||
    action.startsWith("account_")
  ) {
    return "edit";
  }
  return "view";
}

/** 교사 전화번호는 가운데를 가리고 끝 네 자리만 보인다("010-****-1234"). 번호가 모자라면 null. */
export function maskTeacherPhone(phone: string | null): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  const area = digits.startsWith("02") ? "02" : digits.slice(0, 3);
  return `${area}-****-${digits.slice(-4)}`;
}

// resource_key 는 두 종류가 섞여 들어온다. 콘솔 쓰기 라우트의 키와, 설정 이력 트리거(fn_log_settings_change)가
// 넣는 테이블 이름, 위닝 관리자 게이트의 메뉴 키다. 여기 없는 키는 원문을 그대로 낸다.
const MENU_LABELS: Record<string, string> = {
  enrollment: "이용현황",
  coaching: "코칭",
  coachingPdf: "코칭 PDF",
  coachingReport: "코칭 리포트",
  coachingReportPdf: "코칭 리포트 PDF",
  coachingService: "코칭 서비스",
  counselStatus: "상담 상태",
  premiumOverview: "프리미엄 종합현황표",
  studentDetail: "학생 상세",
  studentFlag: "학생 표시",
  studentEnrollment: "학적",
  enrollmentRequest: "학적 수정 요청",
  teacherMemo: "선생님 메모",
  teacherMemoList: "선생님 메모 목록",
  classGroup: "반 묶음",
  classCapacity: "반 정원",
  schoolYear: "학년도",
  "console.students": "학생 목록",
  "console.teachers": "선생님 계정 관리",
  "console.teacher_assignments": "선생님 배정",
  "console.org-info": "기관 정보",
  teacherConsoleProxy: "본사 대행",
  tenant_service_settings: "기관 서비스 설정",
  student_usage_overrides: "학생별 이용 한도",
  tenants: "기관 계약 정보",
  members: "회원 목록",
  mentorApplications: "멘토 신청 내역",
  premiumConsults: "프리미엄 상담 신청 내역",
  premiumDesignations: "프리미엄 회원 지정",
  issuedAccounts: "프리미엄 발급 계정",
  qnaPosts: "온라인문의",
  revenue: "매출 및 결제",
  adminRoles: "관리자 권한 관리",
  adminMembers: "관리자 관리",
};

export function menuLabel(resourceKey: string): string {
  return MENU_LABELS[resourceKey] ?? resourceKey;
}

const PROGRAM_LABELS: Record<string, string> = {
  diagnose: "학습진단",
  target: "목표관리",
  growth: "성장설계",
  suhaeng: "수행평가",
  inquiry: "심화탐구",
  selfeval: "자기평가",
};

const COLUMN_LABELS: Record<string, string> = {
  enabled: "사용",
  starts_on: "시작일",
  ends_on: "종료일",
  monthly_limit: "월 한도",
  term_limit: "학기 한도",
  contract_start_date: "계약 시작일",
  contract_end_date: "계약 종료일",
  term_months: "학기 길이",
  grace_ends_on: "유예 종료일",
  mou_status: "MOU",
  trial_start_date: "시범 시작일",
  trial_end_date: "시범 종료일",
  school_year: "학년도",
  product_kind: "종류",
};

function showValue(value: unknown): string {
  if (value === null || value === undefined) return "없음";
  if (value === true) return "켬";
  if (value === false) return "끔";
  return String(value);
}

// 바뀐 값 뒤 조사. 숫자는 "로", 한글은 받침이 없거나 ㄹ 이면 "로", 아니면 "으로"("없음으로").
function toParticle(text: string): string {
  const last = text.charCodeAt(text.length - 1);
  const isHangul = last >= 0xac00 && last <= 0xd7a3;
  if (!isHangul) return "로";
  const finalConsonant = (last - 0xac00) % 28;
  return finalConsonant === 0 || finalConsonant === 8 ? "로" : "으로";
}

function settingsDetail(meta: Record<string, unknown>): string {
  const before = (meta.before ?? {}) as Record<string, unknown>;
  const after = (meta.after ?? {}) as Record<string, unknown>;
  const programKey = meta.program_key;
  const program =
    typeof programKey === "string"
      ? `${PROGRAM_LABELS[programKey] ?? programKey} `
      : "";
  return Object.keys(after)
    .map((column) => {
      const to = showValue(after[column]);
      return `${program}${COLUMN_LABELS[column] ?? column} ${showValue(before[column])}에서 ${to}${toParticle(to)}`;
    })
    .join(", ");
}

const ADMIN_RESOURCE_KEYS = ["adminRoles", "adminMembers"];

const STATUS_LABELS: Record<string, string> = {
  invited: "초대됨",
  active: "활성",
  suspended: "정지",
};

const LEVEL_LABELS: Record<string, string> = {
  edit: "수정 가능",
  download: "다운로드 가능",
  view: "읽기 전용",
  none: "접근 불가",
};

/** 관리자 계정, 권한을 바꾼 행인지. 이름 표는 이 행이 있을 때만 읽는다. */
export function isAdminPermissionChange(
  entry: Pick<AccessLogContentInput, "action" | "resourceKey">,
): boolean {
  return (
    ADMIN_RESOURCE_KEYS.includes(entry.resourceKey) && entry.action !== "view"
  );
}

// 라우트 행의 before, after 는 객체 하나, 데이터 SQL 행은 바뀐 DB 행(하나 또는 배열)이다.
function toRows(side: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(side) ? side : [side];
  return rows.filter(
    (row): row is Record<string, unknown> =>
      typeof row === "object" && row !== null,
  );
}

function adminFields(
  side: unknown,
  names: AccessLogNames | undefined,
  deletedMenu: { key?: string; label?: string },
): Map<string, AdminField> {
  const fields = new Map<string, AdminField>();
  const roleName = (id: string) => names?.roles.get(id) ?? id;
  const menuName = (key: string) =>
    names?.menus.get(key) ??
    (key === deletedMenu.key ? deletedMenu.label : undefined) ??
    menuLabel(key);

  for (const row of toRows(side)) {
    // 데이터 SQL 행에는 대상(meta.target)이 없어 행의 주인 이름을 값 앞에 붙인다.
    const profileId = row.profile_id;
    const person =
      typeof profileId === "string"
        ? (names?.profiles.get(profileId) ?? profileId)
        : null;
    const permission = (
      owner: string | null,
      resourceKey: string,
      level: unknown,
    ) =>
      fields.set(`permission:${owner}:${resourceKey}`, {
        label: [owner, menuName(resourceKey)].filter(Boolean).join(" "),
        value: LEVEL_LABELS[String(level)] ?? String(level),
        kind: "permission",
      });
    const scalar = (column: string, label: string, value: unknown) => {
      if (typeof value !== "string") return;
      fields.set(`${column}:${person}`, {
        label: [person, label].filter(Boolean).join(" "),
        value,
        kind: "scalar",
      });
    };

    if (typeof row.resource_key === "string") {
      const owner =
        typeof row.role_id === "string" ? roleName(row.role_id) : person;
      permission(owner, row.resource_key, row.level);
      continue;
    }
    // admin_resources 행. 지운 메뉴는 meta.menu 로 이미 보인다.
    if (typeof row.key === "string" && row.key !== deletedMenu.key) {
      fields.set(`menu:${row.key}`, {
        label: "메뉴",
        value: String(row.label ?? row.key),
        kind: "scalar",
      });
    }
    const roleId = row.roleId ?? row.role_id;
    scalar("name", "이름", row.name);
    scalar(
      "role",
      "역할",
      typeof roleId === "string" ? roleName(roleId) : undefined,
    );
    scalar("department", "부서", row.department);
    scalar(
      "status",
      "상태",
      typeof row.status === "string"
        ? (STATUS_LABELS[row.status] ?? row.status)
        : undefined,
    );
    if (Array.isArray(row.items)) {
      for (const item of toRows(row.items)) {
        permission(null, String(item.resourceKey), item.level);
      }
    }
  }
  return fields;
}

// 관리자 계정, 권한 행(감사 설계 v9 G). 사유는 화면의 '사유' 칸이 따로 보인다.
function adminDetail(
  meta: Record<string, unknown>,
  names: AccessLogNames | undefined,
): string {
  const parts: string[] = [];
  const { target } = meta;
  if (typeof target === "string") {
    parts.push(`대상 ${target}`);
  } else if (target) {
    const { email, name } = target as { email: string; name?: string | null };
    parts.push(name ? `대상 ${name}(${email})` : `대상 ${email}`);
  }

  const menu = (meta.menu ?? {}) as { key?: string; label?: string };
  if (menu.label) parts.push(`메뉴 ${menu.label}`);

  const before = adminFields(meta.before, names, menu);
  const after = adminFields(meta.after, names, menu);
  // after 가 아예 없으면 삭제했거나 실패한 요청이라 "이전 값"만 말할 수 있다.
  const hasAfter = meta.after !== undefined;
  for (const [id, field] of new Map([...before, ...after])) {
    const unset = field.kind === "permission" ? "미지정" : undefined;
    const from = before.get(id)?.value;
    const to = after.get(id)?.value;
    if (to === undefined) {
      parts.push(
        hasAfter && unset
          ? `${field.label} ${from}에서 ${unset}${toParticle(unset)}`
          : `이전 ${field.label} ${from}`,
      );
      continue;
    }
    const previous = from ?? (meta.before === undefined ? undefined : unset);
    if (previous === undefined) {
      parts.push(`${field.label} ${to}`);
    } else if (previous !== to) {
      parts.push(`${field.label} ${previous}에서 ${to}${toParticle(to)}`);
    }
  }
  return parts.join(", ");
}

/** 화면 '내용' 칸. 메뉴 이름 뒤에 설정 변경의 전후 값, 관리자 권한 변경 내용, 출력 학급 수를 괄호로 붙인다. */
export function contentSummary(
  entry: AccessLogContentInput,
  names?: AccessLogNames,
): string {
  const label = menuLabel(entry.resourceKey);
  let detail = PREMIUM_ACTION_LABELS[entry.action] ?? "";
  if (isAdminPermissionChange(entry)) {
    detail = adminDetail(entry.meta ?? {}, names);
  } else if (entry.action === "settings_change" && entry.meta) {
    detail = settingsDetail(entry.meta);
  } else if (entry.action === "export" && entry.rowCount !== null) {
    detail = `반 ${entry.rowCount}`;
  }
  const text = detail === "" ? label : `${label} (${detail})`;
  // adminWrite 가 meta.status 에 HTTP 상태를 숫자로 남긴다. 문자열 status 는 다른 뜻이라 건드리지 않는다.
  const status = entry.meta?.status;
  if (typeof status === "number" && status >= 400) {
    return `${text} 실패(${status})`;
  }
  return text;
}

export function actionsOfKind(kind: AccessLogKind): string[] {
  return ACCESS_LOG_ACTIONS.filter((action) => kindOf(action) === kind);
}
