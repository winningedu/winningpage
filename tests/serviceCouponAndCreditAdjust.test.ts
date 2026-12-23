import { SERVICE_CREDIT_PROGRAMS } from "@winning/api/_lib/service-credit/programs.js";
import { ADMIN_MENU_KEYS } from "@winning/shared/admin-permission/menu.js";
import { SERVICE_COUPON_PROGRAMS } from "@winning/shared/coupon/service.js";
import { describe, expect, it } from "vitest";

// 서비스 제공 쿠폰(고객이 받는 혜택)을 만들어도 서비스이용횟수조정(관리자가 바로 주는 조정)은 남는다.
describe("서비스 제공 쿠폰과 서비스이용횟수조정", () => {
  it("서비스이용횟수조정 메뉴를 그대로 둔다 (CPN-02#4.9)", () => {
    expect(ADMIN_MENU_KEYS).toContain("serviceCreditAdjust");
  });

  it("두 길은 같은 여섯 서비스를 주고 목표관리는 둘 다 기간으로만 준다 (CPN-02#4.9)", () => {
    expect(SERVICE_COUPON_PROGRAMS.map((p) => [p.key, p.periodOnly])).toEqual(
      SERVICE_CREDIT_PROGRAMS.map((p) => [p.programKey, p.periodBased]),
    );
  });
});
