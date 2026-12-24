// 목록 판정: 전체를 감싸는 구간 한 번으로 끝나는 경우와 행별로 내려가는 경우. DB 함수는 가짜가 같은 규칙으로 답한다.

import { beforeEach, describe, expect, test } from "vitest";
import { filterParentVisible } from "#api/_lib/premium/parentView.js";
import type { Db } from "#api/_lib/types.js";

const at = (day: number) =>
  new Date(Date.UTC(2026, 0, day)).toISOString() as string;

interface Row {
  from: string;
  to: string;
}

// 막힌 구간. fn_premium_parent_can_view 처럼 겹치면 거짓, 뒤집힌 구간도 거짓이다.
let blocked: Row | null;
let calls: Row[];

const db = {
  rpc: async (_name: string, args: { p_from: string; p_to: string }) => {
    calls.push({ from: args.p_from, to: args.p_to });
    const overlaps =
      blocked !== null &&
      args.p_from <= blocked.to &&
      args.p_to >= blocked.from;
    return { data: args.p_from <= args.p_to && !overlaps, error: null };
  },
} as unknown as Db;

const visible = (rows: Row[]) =>
  filterParentVisible(db, "parent", "student", rows, (row) => row);

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    from: at(i + 1),
    to: at(i + 1),
  }));

beforeEach(() => {
  blocked = null;
  calls = [];
});

describe("filterParentVisible", () => {
  test("모두 볼 수 있으면 감싸는 구간으로 한 번만 묻는다", async () => {
    const list = rows(40).reverse();
    expect(await visible(list)).toEqual(list);
    expect(calls).toEqual([{ from: at(1), to: at(40) }]);
  });

  test("막힌 구간이 섞이면 행별 판정과 같은 결과를 준다", async () => {
    blocked = { from: at(3), to: at(4) };
    const list = rows(6);
    expect(await visible(list)).toEqual([list[0], list[1], list[4], list[5]]);
  });

  test("뒤집힌 구간의 행이 있으면 처음부터 행별로 물어 그 행은 막힌다", async () => {
    const [first, second] = rows(2) as [Row, Row];
    const inverted = { from: at(9), to: at(2) };
    expect(await visible([first, inverted, second])).toEqual([first, second]);
    expect(calls).toHaveLength(3);
  });

  test("행이 없으면 묻지 않는다", async () => {
    expect(await visible([])).toEqual([]);
    expect(calls).toEqual([]);
  });
});
