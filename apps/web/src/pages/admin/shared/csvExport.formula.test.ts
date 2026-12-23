import { expect, test } from "vitest";
import { csvBody } from "@/pages/admin/shared/csvExport";

// REV-01#18.6
test.each([
  "=",
  "+",
  "-",
  "@",
  "\t",
  "\r",
  "\n",
  "\uFF1D",
  "\uFF0B",
  "\uFF0D",
  "\uFF20",
])("셀이 %j 로 시작하면 앞에 작은따옴표를 붙인다", (head) => {
  const value = `${head}HYPERLINK("a")`;
  expect(csvBody([{ name: value }], [{ key: "name" }])).toBe(
    `"'${head}HYPERLINK(""a"")"`,
  );
});
