import { describe, expect, test } from "vitest";
import {
  ADMIN_ENGINE_SECTION_KEYS,
  ADMIN_SECTION_KEYS,
  ADMIN_SERVER_PAGINATE_SECTION_KEYS,
} from "@/pages/admin/adminSectionKeys";
import { adminSettingsConfigs } from "@/pages/admin/configs/adminSettings";
import { admissionConfigs } from "@/pages/admin/configs/admission";
import { analyticsConfigs } from "@/pages/admin/configs/analytics";
import { boardConfigs } from "@/pages/admin/configs/board";
import { goalConfigs } from "@/pages/admin/configs/goal";
import { mainConfigs } from "@/pages/admin/configs/main";
import { memberConfigs } from "@/pages/admin/configs/member";
import { revenueConfigs } from "@/pages/admin/configs/revenue";
import { winningConfigs } from "@/pages/admin/configs/winning";

type Flags = {
  custom?: boolean;
  comingSoon?: boolean;
  serverPaginate?: boolean;
};

// Admin.tsx 의 CONFIGS 와 같은 조립. adminRoutes 는 CONFIGS 를 import 하지 못해 키 목록을 따로 든다.
const CONFIGS: Record<string, unknown> = {
  ...mainConfigs,
  ...boardConfigs,
  ...admissionConfigs,
  ...memberConfigs,
  ...winningConfigs,
  ...revenueConfigs,
  ...goalConfigs,
  ...adminSettingsConfigs,
  ...analyticsConfigs,
};

describe("ADMIN_ENGINE_SECTION_KEYS", () => {
  test("custom 도 comingSoon 도 아닌 CONFIGS 키와 같다", () => {
    const derived = Object.entries(CONFIGS as Record<string, Flags>)
      .filter(([, config]) => !config.custom && !config.comingSoon)
      .map(([key]) => key)
      .sort();
    expect([...ADMIN_ENGINE_SECTION_KEYS].sort()).toEqual(derived);
  });
});

describe("ADMIN_SERVER_PAGINATE_SECTION_KEYS", () => {
  test("serverPaginate 가 켜진 CONFIGS 키와 같다", () => {
    const derived = Object.entries(CONFIGS as Record<string, Flags>)
      .filter(([, config]) => config.serverPaginate)
      .map(([key]) => key)
      .sort();
    expect([...ADMIN_SERVER_PAGINATE_SECTION_KEYS].sort()).toEqual(derived);
  });
});

describe("ADMIN_SECTION_KEYS", () => {
  // 설정이 없는 키에 라우트가 생기면 그 화면이 던지고, 권한이 그것뿐인 직원이 그리로 보내진다.
  test("premiumDesignations 는 라우트 키와 custom 화면 설정이 있다", () => {
    expect(ADMIN_SECTION_KEYS).toContain("premiumDesignations");
    expect(memberConfigs.premiumDesignations).toMatchObject({
      title: "프리미엄 회원 지정",
      custom: true,
      customComponentKey: "premiumDesignations",
    });
  });

  test("접근 로그 화면은 지정 메뉴를 이름으로 보여 준다", () => {
    const column = adminSettingsConfigs.adminAccessLogs?.columns?.find(
      (c) => c.key === "resource_key",
    );
    expect(column).toMatchObject({
      options: expect.arrayContaining([
        { value: "premiumDesignations", label: "프리미엄 회원 지정" },
      ]),
    });
  });
});
