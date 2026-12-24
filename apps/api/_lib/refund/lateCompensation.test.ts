// 자동 취소 실패 신청의 환급 기한과 지연배상금 셈(REV-02#1.17, REV-02#1.18).

import { describe, expect, test } from "vitest";
import {
  lateCompensationFor,
  lateCompensationRoute,
} from "#api/_lib/refund/lateCompensation.js";

// 2026-12-01 은 화요일이다. 결제한 날부터 토요일, 일요일을 빼고 3영업일째가 기한이다(12-04 금요일).
const BASE = { paidOn: "2026-12-01", amount: 100000, cardPaidOn: null };

describe("lateCompensationRoute", () => {
  test.each([
    ["가상계좌", "account"],
    ["계좌이체", "account"],
    ["카드", "card"],
    ["간편결제", "card"],
    ["휴대폰", null],
    [null, null],
  ])("REV-02#1.17 결제수단 %s 는 %s 로 나눈다", (method, route) => {
    expect(lateCompensationRoute(method)).toBe(route);
  });
});

describe("lateCompensationFor", () => {
  test("REV-02#1.17 계좌이체는 기한 다음 날부터 환급한 날까지 연 15퍼센트를 365일로 일할하고 원 미만을 올린다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "계좌이체",
      endOn: "2026-12-14",
    });

    // 기한 12-04, 지연 12-05 ~ 12-14 는 10일이다. 100000 * 0.15 * 10 / 365 = 410.958...
    expect(r).toMatchObject({
      dueOn: "2026-12-04",
      route: "account",
      lateDays: 10,
      amount: 411,
    });
  });

  test("REV-02#1.17 기한 안에 환급하면 지연배상금은 0원이다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "가상계좌",
      endOn: "2026-12-04",
    });

    expect(r).toMatchObject({ lateDays: 0, amount: 0 });
  });

  test("REV-02#1.17 기한 하루 뒤에 환급하면 1일을 센다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "가상계좌",
      endOn: "2026-12-05",
    });

    expect(r).toMatchObject({ lateDays: 1, amount: 42 });
  });

  test("REV-02#1.18 카드는 결제한 사람이 대금을 낸 날부터 환급한 날까지 센다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "카드",
      cardPaidOn: "2026-12-10",
      endOn: "2026-12-14",
    });

    // 12-10 ~ 12-14 는 5일이다. 100000 * 0.15 * 5 / 365 = 205.479...
    expect(r).toMatchObject({
      route: "card",
      cardPaidOn: "2026-12-10",
      lateDays: 5,
      amount: 206,
    });
  });

  test("REV-02#1.18 카드는 대금을 낸 날을 넣기 전에는 셈하지 않는다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "간편결제",
      endOn: "2026-12-14",
    });

    expect(r).toMatchObject({ cardPaidOn: null, lateDays: 0, amount: 0 });
  });

  test("REV-02#1.18 대금을 낸 날이 환급한 날보다 늦으면 0일이다", () => {
    const r = lateCompensationFor({
      ...BASE,
      method: "카드",
      cardPaidOn: "2026-12-20",
      endOn: "2026-12-14",
    });

    expect(r).toMatchObject({ lateDays: 0, amount: 0 });
  });

  test("REV-02#1.18 원 미만은 올린다(딱 떨어지면 그대로)", () => {
    const r = lateCompensationFor({
      method: "계좌이체",
      paidOn: "2026-12-01",
      cardPaidOn: null,
      amount: 36500,
      endOn: "2026-12-14",
    });

    // 36500 * 0.15 * 10 / 365 = 150 이다.
    expect(r?.amount).toBe(150);
  });

  test("REV-02#1.17 모르는 결제수단은 셈하지 않는다", () => {
    expect(
      lateCompensationFor({ ...BASE, method: "휴대폰", endOn: "2026-12-14" }),
    ).toBeNull();
  });
});
