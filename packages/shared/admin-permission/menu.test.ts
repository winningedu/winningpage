// 메뉴 키 목록과 권한 레벨. 화면 라우트, 사이드바, 서버 permission.key 가 같은 목록을 쓴다.

import { describe, expect, test } from "vitest";
import {
  ADMIN_LEVELS,
  ADMIN_MENU_KEYS,
  isAdminLevel,
  levelAllows,
} from "#shared/admin-permission/menu.js";

describe("ADMIN_MENU_KEYS", () => {
  test("중복이 없다", () => {
    expect(new Set(ADMIN_MENU_KEYS).size).toBe(ADMIN_MENU_KEYS.length);
  });

  test("온라인문의 관리자 라우트가 쓰는 qnaPosts 키가 있다", () => {
    expect(ADMIN_MENU_KEYS).toContain("qnaPosts");
  });

  test("REV-01#1.10: 구 메뉴 수강 신청 내역의 키 enrollments 가 없다", () => {
    expect(ADMIN_MENU_KEYS as readonly string[]).not.toContain("enrollments");
  });

  test("REV-03#1.4: 환불 수기 대장의 키 refunds 가 없다", () => {
    expect(ADMIN_MENU_KEYS as readonly string[]).not.toContain("refunds");
  });

  test("ADM: 프리미엄 회원 지정 키는 프리미엄 상담 신청 내역 바로 뒤에 있다", () => {
    const at = ADMIN_MENU_KEYS.indexOf("premiumConsults");
    expect(ADMIN_MENU_KEYS[at + 1]).toBe("premiumDesignations");
  });

  test("별칭 메뉴와 대상 메뉴가 함께 있다", () => {
    expect(ADMIN_MENU_KEYS).toEqual(
      expect.arrayContaining(["memberPurge", "memberPurgeLogs", "tenants"]),
    );
  });
});

describe("ADMIN_LEVELS", () => {
  // REV-01#18: 다운로드는 조회와 따로 권한으로 막을 수 있다(No.2).
  test("조회, 다운로드, 수정 세 단계이고 뒤 단계가 앞 단계를 포함한다", () => {
    expect(ADMIN_LEVELS).toEqual(["view", "download", "edit"]);
  });

  test("isAdminLevel 은 세 값만 받는다", () => {
    expect(["view", "download", "edit", "none", ""].map(isAdminLevel)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  test.each([
    ["view", [true, false, false]],
    ["download", [true, true, false]],
    ["edit", [true, true, true]],
    ["none", [false, false, false]],
    ["", [false, false, false]],
    [undefined, [false, false, false]],
  ])("%s 권한이 view, download, edit 요구를 채우는가", (have, expected) => {
    expect(ADMIN_LEVELS.map((need) => levelAllows(have, need))).toEqual(
      expected,
    );
  });
});
