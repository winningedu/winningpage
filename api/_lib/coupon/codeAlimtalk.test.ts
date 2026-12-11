// CPN-05#4.7: 코드 쿠폰은 알림톡으로 보내지 않는다. 코드 쿠폰을 만들고 조회하고 쓰는 서버 코드가
// 알림톡 발송 모듈을 부르지 않는지 소스를 읽어 확인하는 방어 시험이다(템플릿이나 문구는 건드리지 않는다).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const root = new URL("../../", import.meta.url);

// 코드 쿠폰을 만들거나(관리자), 코드로 조회하거나(결제), 쓰는(승인과 결제) 서버 파일이다.
const CODE_COUPON_FILES = [
  "_routes/admin/coupons.ts",
  "_routes/checkout/coupon-by-code.ts",
  "_routes/checkout/usable-coupons.ts",
  "_routes/checkout/respond-enrollment.ts",
  "_routes/checkout/parent-purchase.ts",
  "_routes/checkout/order.ts",
  "_routes/site/coupons.ts",
  "_routes/payment/confirm-payment.ts",
  ...readdirSync(new URL("_lib/coupon/", root))
    .filter((name) => name.endsWith(".ts") && !name.includes(".test."))
    .map((name) => `_lib/coupon/${name}`),
];

const SEND_PATH =
  /messaging\/(alimtalk|aligo)|sendAndLog|sendAlimtalk|alimtalkSend|\/notify\.js|kakao\/notify/;

describe("CPN-05#4.7 코드 쿠폰은 알림톡으로 보내지 않는다", () => {
  test.each(CODE_COUPON_FILES)(
    "CPN-05#4.7 %s 는 알림톡 발송 경로를 부르지 않는다",
    (path) => {
      const source = readFileSync(new URL(path, root), "utf8");
      expect(source).not.toMatch(SEND_PATH);
    },
  );

  test("CPN-05#4.7 알림톡 템플릿 중 코드 쿠폰용은 없다", () => {
    const templates = readFileSync(
      new URL("_lib/messaging/alimtalkTemplates.ts", root),
      "utf8",
    );
    const keys = [...templates.matchAll(/codeEnv: "(ALIGO_TPL_[A-Z_]+)"/g)].map(
      (m) => String(m[1]),
    );
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => /COUPON/.test(key))).toEqual([
      "ALIGO_TPL_SIGNUP_COUPON",
    ]);
  });

  test("CPN-05#4.7 쿠폰 안내 템플릿을 보내는 곳은 가입 축하 하나뿐이다", () => {
    const users = readdirSync(new URL("_routes/", root), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((p) => p.endsWith(".ts") && !p.includes(".test."))
      .filter((p) =>
        /signupCoupon/.test(
          readFileSync(new URL(`_routes/${p}`, root), "utf8"),
        ),
      );
    expect(users).toEqual(["account/signup-welcome.ts"]);
  });
});
