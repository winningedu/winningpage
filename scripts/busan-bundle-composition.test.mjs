// PRD-04#5.11: 부산캠퍼스 패키지 구성은 파일97을 따른다. 데이터 파일의 값 6줄을 읽어 고정한다(DB에 쓰지 않는다).
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const sql = readFileSync(
  new URL("./busan-oct-goal-gift-data.sql", import.meta.url),
  "utf8",
);

function busanRows() {
  const block = sql.slice(
    sql.indexOf("-- 부산 번들: 6항목"),
    sql.indexOf("where p.slug = 'busan-9900'"),
  );
  const rows = [
    ...block.matchAll(
      /\('(\w+)',\s*(null::int|\d+),\s*(null::int|\d+),\s*(null::int|\d+),\s*(\d+)\)/g,
    ),
  ];
  /** @param {string} text */
  const num = (text) => (text.startsWith("null") ? null : Number(text));
  return rows.map((match) => {
    const [, program = "", months = "", quota = "", validity = "", price = ""] =
      match;
    return {
      program,
      months: num(months),
      quota: num(quota),
      validityDays: num(validity),
      listPrice: Number(price),
    };
  });
}

test("PRD-04#5.11 부산 패키지 구성 6줄의 기간 횟수 유효기간이 파일97과 같다", () => {
  expect(busanRows()).toEqual([
    {
      program: "diagnose",
      months: null,
      quota: 1,
      validityDays: 30,
      listPrice: 10000,
    },
    {
      program: "target",
      months: 1,
      quota: null,
      validityDays: null,
      listPrice: 25000,
    },
    {
      program: "growth",
      months: null,
      quota: 1,
      validityDays: 30,
      listPrice: 18000,
    },
    {
      program: "suhaeng",
      months: 1,
      quota: 2,
      validityDays: null,
      listPrice: 5000,
    },
    {
      program: "inquiry",
      months: 1,
      quota: 2,
      validityDays: null,
      listPrice: 5000,
    },
    {
      program: "selfeval",
      months: 1,
      quota: 2,
      validityDays: null,
      listPrice: 7500,
    },
  ]);
});
