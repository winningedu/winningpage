import { expect, test } from "vitest";
import { formatValue } from "@/pages/admin/shared/csvExport";

test("yesNo 컬럼은 참과 거짓을 예와 아니오로 보이고 값이 없으면 대시다", () => {
  expect(formatValue(true, "yesNo")).toBe("예");
  expect(formatValue(false, "yesNo")).toBe("아니오");
  expect(formatValue(null, "yesNo")).toBe("-");
});
