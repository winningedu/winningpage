import { expect, test } from "vitest";
import { formatPaidAt } from "@/pages/admin/revenue/format";

test("결제 일시를 2026. 12. 10. 22:09 모양으로 보인다", () => {
  expect(formatPaidAt("2026-12-10T13:09:00Z", "Asia/Seoul")).toBe(
    "2026. 12. 10. 22:09",
  );
});

test("자정은 00 시로 보인다", () => {
  expect(formatPaidAt("2026-12-09T15:00:00Z", "Asia/Seoul")).toBe(
    "2026. 12. 10. 00:00",
  );
});
