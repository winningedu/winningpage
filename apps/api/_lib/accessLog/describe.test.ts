// 접근 로그 한 줄을 화면 항목으로 풀어 주는 순수 함수 검증(사 #170, 교 #66, 결정 102.5).

import { describe, expect, test } from "vitest";
import {
  actionsOfKind,
  contentSummary,
  kindLabel,
  kindOf,
  maskTeacherPhone,
  menuLabel,
} from "#api/_lib/accessLog/describe.js";

// admin_access_logs_action_check(20261105043132_b2b_access_log_extension) 와 1:1.
const ALL_ACTIONS = [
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

describe("kindOf", () => {
  test("CHECK 에 있는 모든 동작이 구분을 가진다", () => {
    for (const action of ALL_ACTIONS) {
      expect([
        "view",
        "unmask",
        "edit",
        "create",
        "delete",
        "export",
        "proxy",
        "studentEntry",
      ]).toContain(kindOf(action));
    }
  });

  test.each([
    ["view", "조회"],
    ["report_view", "조회"],
    // REV-01#16.3. 마스킹 해제는 조회와 다른 기록 종류라 접근 기록 화면에서 따로 찾는다.
    ["unmask", "마스킹 해제"],
    ["update", "수정"],
    ["create", "등록"],
    ["delete", "삭제"],
    ["settings_change", "수정"],
    ["account_reissue", "수정"],
    ["password_set", "수정"],
    ["teacher_import", "수정"],
    ["member_purge", "수정"],
    ["export", "출력"],
    ["download", "출력"],
    ["proxy_start", "대행"],
    ["proxy_end", "대행"],
    ["premium_designate", "등록"],
    ["premium_release", "수정"],
    ["premium_end_date", "수정"],
    ["premium_contract_parent", "수정"],
    ["premium_consent", "수정"],
    ["premium_material_upload", "등록"],
    // ADM-012: 본사 콘솔 대행과 다른 기록이라 따로 찾는다.
    ["student_entry_start", "학생 계정 진입"],
    ["student_entry_end", "학생 계정 진입"],
  ])("%s 는 %s", (action, label) => {
    expect(kindLabel(kindOf(action))).toBe(label);
  });
});

describe("actionsOfKind", () => {
  test("마스킹 해제 구분은 unmask 만 돌려주고 조회 구분에서는 뺀다", () => {
    expect(actionsOfKind("unmask")).toEqual(["unmask"]);
    expect(actionsOfKind("view")).not.toContain("unmask");
  });

  test("등록과 삭제 구분은 각자의 동작만 돌려준다", () => {
    expect(actionsOfKind("create")).toEqual([
      "create",
      "premium_designate",
      "premium_material_upload",
    ]);
    expect(actionsOfKind("delete")).toEqual(["delete"]);
  });
});

describe("maskTeacherPhone", () => {
  test.each([
    ["01012341234", "010-****-1234"],
    ["010-5678-9012", "010-****-9012"],
    ["0212345678", "02-****-5678"],
  ])("%s 는 %s", (phone, masked) => {
    expect(maskTeacherPhone(phone)).toBe(masked);
  });

  test("비었거나 너무 짧으면 null", () => {
    expect(maskTeacherPhone(null)).toBeNull();
    expect(maskTeacherPhone("")).toBeNull();
    expect(maskTeacherPhone("123")).toBeNull();
  });
});

describe("menuLabel", () => {
  test.each([
    ["enrollment", "이용현황"],
    ["tenant_service_settings", "기관 서비스 설정"],
    ["student_usage_overrides", "학생별 이용 한도"],
    ["members", "회원 목록"],
    ["qnaPosts", "온라인문의"],
    ["teacherMemo", "선생님 메모"],
    ["teacherMemoList", "선생님 메모 목록"],
    ["coachingReportPdf", "코칭 리포트 PDF"],
    ["classGroup", "반 묶음"],
    ["classCapacity", "반 정원"],
    ["console.teachers", "선생님 계정 관리"],
    ["console.teacher_assignments", "선생님 배정"],
  ])("%s 는 %s", (key, label) => {
    expect(menuLabel(key)).toBe(label);
  });

  test("모르는 키는 원문 그대로", () => {
    expect(menuLabel("somethingNew")).toBe("somethingNew");
  });
});

describe("contentSummary", () => {
  test.each([
    ["premium_designate", "지정"],
    ["premium_release", "지정 해제"],
    ["premium_end_date", "종료일 수정"],
    ["premium_contract_parent", "계약 학부모 변경"],
    ["premium_consent", "동의 기록 변경"],
    ["premium_material_upload", "자료 업로드"],
    ["student_entry_start", "학생 계정 진입 시작"],
    ["student_entry_end", "학생 계정 진입 종료"],
  ])("프리미엄 동작 %s 는 메뉴 뒤에 %s 를 붙인다", (action, name) => {
    expect(
      contentSummary({
        action,
        resourceKey: "premiumDesignations",
        rowCount: null,
        meta: null,
      }),
    ).toBe(`프리미엄 회원 지정 (${name})`);
  });

  test("설정 변경은 프로그램, 항목, 이전 값과 바뀐 값을 풀어 쓴다", () => {
    expect(
      contentSummary({
        action: "settings_change",
        resourceKey: "tenant_service_settings",
        rowCount: null,
        meta: {
          program_key: "diagnose",
          before: { monthly_limit: 1 },
          after: { monthly_limit: 2 },
        },
      }),
    ).toBe("기관 서비스 설정 (학습진단 월 한도 1에서 2로)");
  });

  test("기관 시범기간 변경은 시범 시작일, 시범 종료일 이름으로 보인다(결정 117)", () => {
    const text = contentSummary({
      action: "settings_change",
      resourceKey: "tenants",
      rowCount: null,
      meta: {
        before: { trial_start_date: null, trial_end_date: null },
        after: { trial_start_date: "2026-11-24", trial_end_date: "2026-12-23" },
      },
    });
    expect(text).toContain("시범 시작일");
    expect(text).toContain("시범 종료일");
    expect(text).not.toContain("trial_");
  });

  test("값이 없던 항목은 없음으로, 여러 항목은 쉼표로 잇는다", () => {
    expect(
      contentSummary({
        action: "settings_change",
        resourceKey: "student_usage_overrides",
        rowCount: null,
        meta: {
          program_key: "growth",
          before: { monthly_limit: null, term_limit: 3 },
          after: { monthly_limit: 2, term_limit: null },
        },
      }),
    ).toBe(
      "학생별 이용 한도 (성장설계 월 한도 없음에서 2로, 성장설계 학기 한도 3에서 없음으로)",
    );
  });

  test("출력은 반 수를 붙인다", () => {
    expect(
      contentSummary({
        action: "export",
        resourceKey: "enrollment",
        rowCount: 3,
        meta: {},
      }),
    ).toBe("이용현황 (반 3)");
  });

  test("덧붙일 내용이 없으면 메뉴 이름만", () => {
    expect(
      contentSummary({
        action: "view",
        resourceKey: "studentDetail",
        rowCount: null,
        meta: {},
      }),
    ).toBe("학생 상세");
  });

  const writeRow = (status: unknown) => ({
    action: "update",
    resourceKey: "tenants",
    rowCount: null,
    meta: { status },
  });

  test("2xx 쓰기 기록은 결과를 붙이지 않는다", () => {
    expect(contentSummary(writeRow(200))).toBe("기관 계약 정보");
  });

  test("4xx 쓰기 기록은 실패와 상태 코드를 붙인다", () => {
    expect(contentSummary(writeRow(422))).toBe("기관 계약 정보 실패(422)");
  });

  test("5xx 쓰기 기록은 실패와 상태 코드를 붙인다", () => {
    expect(contentSummary(writeRow(500))).toBe("기관 계약 정보 실패(500)");
  });

  test("meta.status 가 문자열이면 출력이 바뀌지 않는다", () => {
    expect(contentSummary(writeRow("inactive"))).toBe("기관 계약 정보");
  });
});

test("기관의 학년도와 종류 변경은 한글 칸 이름으로 보인다", () => {
  expect(
    contentSummary({
      action: "settings_change",
      resourceKey: "tenants",
      rowCount: null,
      meta: {
        before: { school_year: 2026, product_kind: "일반" },
        after: { school_year: 2027, product_kind: "프리미엄" },
      },
    }),
  ).toBe("기관 계약 정보 (학년도 2026에서 2027로, 종류 일반에서 프리미엄으로)");
});

// 감사 설계 v9 G(AUD-G). adminRoles, adminMembers 행은 대상, 역할 이름, 권한 항목, 상태 변화를 읽을 수 있게 보인다.
describe("contentSummary 관리자 계정과 권한 행", () => {
  const names = {
    roles: new Map([
      ["role-1", "편집자"],
      ["role-2", "운영팀"],
    ]),
    menus: new Map([
      ["members", "학생, 학부모 정보"],
      ["revenue", "매출 및 결제"],
    ]),
    profiles: new Map([["p-1", "이관리"]]),
  };
  const staffTarget = { email: "kim@example.com", name: "김관리" };
  const summary = (
    resourceKey: string,
    action: string,
    meta: Record<string, unknown>,
  ) => contentSummary({ action, resourceKey, rowCount: null, meta }, names);

  test("관리자 수정은 대상과 바뀐 역할, 부서, 상태를 보인다", () => {
    expect(
      summary("adminMembers", "update", {
        status: 200,
        target: staffTarget,
        before: { roleId: "role-1", department: "기획", status: "active" },
        after: { roleId: "role-2", department: "기획", status: "suspended" },
      }),
    ).toBe(
      "관리자 관리 (대상 김관리(kim@example.com), 역할 편집자에서 운영팀으로, 상태 활성에서 정지로)",
    );
  });

  test("초대는 이전 값이 없으면 새 값만 보이고 confirmExisting 은 보이지 않는다", () => {
    expect(
      summary("adminMembers", "create", {
        status: 201,
        target: { email: "new@example.com", name: null },
        before: {},
        after: {
          roleId: "role-1",
          department: "운영",
          confirmExisting: false,
        },
      }),
    ).toBe("관리자 관리 (대상 new@example.com, 역할 편집자, 부서 운영)");
  });

  test("개별 권한 저장은 메뉴별 전후를 보이고 없는 항목은 미지정이다", () => {
    expect(
      summary("adminMembers", "update", {
        status: 200,
        target: staffTarget,
        before: {
          items: [
            { resourceKey: "members", level: "view" },
            { resourceKey: "revenue", level: "edit" },
          ],
        },
        after: {
          items: [
            { resourceKey: "members", level: "edit" },
            { resourceKey: "unknownKey", level: "none" },
          ],
        },
      }),
    ).toBe(
      "관리자 관리 (대상 김관리(kim@example.com), 학생, 학부모 정보 읽기 전용에서 수정 가능으로, 매출 및 결제 수정 가능에서 미지정으로, unknownKey 미지정에서 접근 불가로)",
    );
  });

  // REV-01#18: 다운로드는 조회와 따로 주는 권한 단계다.
  test("다운로드 단계로 바꾼 것은 다운로드 가능으로 보인다", () => {
    expect(
      summary("adminMembers", "update", {
        status: 200,
        target: staffTarget,
        before: { items: [{ resourceKey: "revenue", level: "view" }] },
        after: { items: [{ resourceKey: "revenue", level: "download" }] },
      }),
    ).toBe(
      "관리자 관리 (대상 김관리(kim@example.com), 매출 및 결제 읽기 전용에서 다운로드 가능으로)",
    );
  });

  test("권한 묶음 삭제는 지운 이름과 항목을 이전 값으로 보인다", () => {
    expect(
      summary("adminRoles", "delete", {
        status: 204,
        target: "편집자",
        before: {
          name: "편집자",
          items: [{ resourceKey: "members", level: "edit" }],
        },
      }),
    ).toBe(
      "관리자 권한 관리 (대상 편집자, 이전 이름 편집자, 이전 학생, 학부모 정보 수정 가능)",
    );
  });

  test("실패한 저장은 이전 값과 실패 상태를 보인다", () => {
    expect(
      summary("adminRoles", "update", {
        status: 500,
        target: "편집자",
        before: { name: "편집자" },
      }),
    ).toBe("관리자 권한 관리 (대상 편집자, 이전 이름 편집자) 실패(500)");
  });

  test("메뉴 삭제 데이터 SQL 행은 meta.menu.label 과 지운 권한 행을 보인다", () => {
    expect(
      summary("adminRoles", "settings_change", {
        menu: { key: "enrollments", label: "수강 신청 내역" },
        before: [
          { role_id: "role-1", resource_key: "enrollments", level: "edit" },
          { profile_id: "p-1", resource_key: "enrollments", level: "view" },
          { key: "enrollments", label: "수강 신청 내역" },
        ],
      }),
    ).toBe(
      "관리자 권한 관리 (메뉴 수강 신청 내역, 이전 편집자 수강 신청 내역 수정 가능, 이전 이관리 수강 신청 내역 읽기 전용)",
    );
  });

  test("관리자 데이터 SQL 행은 DB 열 이름의 전후 행을 사람별로 보인다", () => {
    expect(
      summary("adminMembers", "settings_change", {
        before: [{ profile_id: "p-1", role_id: "role-1", status: "active" }],
        after: [{ profile_id: "p-1", role_id: "role-1", status: "suspended" }],
      }),
    ).toBe("관리자 관리 (이관리 상태 활성에서 정지로)");
  });

  test("초대 수락 행은 대상과 상태 변화를 보인다", () => {
    expect(
      summary("adminMembers", "update", {
        route: "fn_activate_admin_member",
        target: staffTarget,
        before: { status: "invited" },
        after: { status: "active" },
      }),
    ).toBe(
      "관리자 관리 (대상 김관리(kim@example.com), 상태 초대됨에서 활성으로)",
    );
  });

  test("이름을 모르는 역할과 사람은 id 를 그대로 보인다", () => {
    expect(
      summary("adminMembers", "settings_change", {
        after: { profile_id: "p-9", role_id: "role-9" },
      }),
    ).toBe("관리자 관리 (p-9 역할 role-9)");
  });

  test("조회 행은 메뉴 이름만 보인다", () => {
    expect(
      contentSummary({
        action: "view",
        resourceKey: "adminMembers",
        rowCount: null,
        meta: null,
      }),
    ).toBe("관리자 관리");
  });
});
