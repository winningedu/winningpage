import * as zone from "@winning/core/time/zone.js";
import { afterEach, expect, test, vi } from "vitest";
import { formatValue } from "@/pages/admin/shared/csvExport";

afterEach(() => {
  vi.restoreAllMocks();
});

test("datetime 은 브라우저 시간대의 2026. 12. 10. 22:09 모양으로 낸다", () => {
  vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
  expect(formatValue("2026-12-10T13:09:00Z", "datetime")).toBe(
    "2026. 12. 10. 22:09",
  );
});

test("datetime 자정은 24 가 아니라 00 시다", () => {
  vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
  expect(formatValue("2026-12-09T15:00:00Z", "datetime")).toBe(
    "2026. 12. 10. 00:00",
  );
});
