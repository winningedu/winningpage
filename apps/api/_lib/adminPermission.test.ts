// 메뉴 키를 판정에 쓰는 권한 키로 바꾸는 규칙(resolvePermissionKey)을 검증한다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const flags = vi.hoisted(() => ({ hqTenantAdmin: true }));

vi.mock("#api/_lib/site.js", () => ({ getSiteKey: () => "schoolmentor" }));

vi.mock("@winning/core/sites/sites.js", () => ({
  SITES: {
    schoolmentor: {
      features: {
        get hqTenantAdmin() {
          return flags.hqTenantAdmin;
        },
      },
    },
  },
}));

import {
  hasSectionPermission,
  resolvePermissionKey,
} from "#api/_lib/adminPermission.js";

beforeEach(() => {
  flags.hqTenantAdmin = true;
});

describe("resolvePermissionKey", () => {
  test("일반 메뉴는 키 그대로다", () => {
    expect(resolvePermissionKey("members")).toBe("members");
  });

  test("최고 관리자 전용 메뉴는 키 그대로다", () => {
    expect(resolvePermissionKey("adminMembers")).toBe("adminMembers");
  });

  test("별칭 메뉴는 사이트 플래그가 켜져 있으면 별칭 대상 키다", () => {
    expect(resolvePermissionKey("memberPurge")).toBe("tenants");
  });

  test("별칭 메뉴는 사이트 플래그가 꺼져 있으면 null 이다", () => {
    flags.hqTenantAdmin = false;
    expect(resolvePermissionKey("memberPurge")).toBeNull();
  });
});

// REV-01#18: 다운로드는 조회와 따로 권한으로 막는다. 다운로드 권한은 조회를 포함하고 수정은 둘 다 포함한다.
describe("hasSectionPermission 의 권한 단계", () => {
  test.each([
    ["view", [true, false, false]],
    ["download", [true, true, false]],
    ["edit", [true, true, true]],
    ["none", [false, false, false]],
  ])(
    "%s 권한이 view, download, edit 요구를 채우는가",
    async (level, expected) => {
      const read = async () => [{ resource_key: "members", level }];

      const answers = await Promise.all(
        (["view", "download", "edit"] as const).map((need) =>
          hasSectionPermission({} as never, "p-1", "members", need, read),
        ),
      );

      expect(answers).toEqual(expected);
    },
  );
});
