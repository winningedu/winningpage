import { describe, expect, test } from "vitest";
import { readPage } from "#api/_lib/db/readPage.js";

interface Result {
  data: unknown[] | null;
  error: { code?: string; message: string } | null;
  count: number | null;
}

const ok = (data: unknown[], count: number | null): Result => ({
  data,
  error: null,
  count,
});
const fail = (code: string): Result => ({
  data: null,
  error: { code, message: code },
  count: null,
});

function fake(...results: Result[]) {
  const ranges: [number, number][] = [];
  const query = (from: number, to: number) => {
    ranges.push([from, to]);
    return Promise.resolve(results[ranges.length - 1] as Result);
  };
  return { query, ranges };
}

const read = (query: ReturnType<typeof fake>["query"], page: number) =>
  readPage(query, page, 20, "목록");

describe("readPage", () => {
  test("정상 쪽은 한 번만 읽는다", async () => {
    const { query, ranges } = fake(ok([1, 2], 42));
    expect(await read(query, 3)).toEqual({ items: [1, 2], total: 42 });
    expect(ranges).toEqual([[40, 59]]);
  });

  test("끝을 넘은 쪽은 416 이든 빈 배열이든 실제 건수를 얻는다", async () => {
    for (const first of [fail("PGRST103"), ok([], 0)]) {
      const { query, ranges } = fake(first, ok([1], 42));
      expect(await read(query, 9)).toEqual({ items: [], total: 42 });
      expect(ranges).toEqual([
        [160, 179],
        [0, 0],
      ]);
    }
  });

  test("0건의 1쪽은 다시 읽지 않는다", async () => {
    const { query, ranges } = fake(ok([], 0));
    expect(await read(query, 1)).toEqual({ items: [], total: 0 });
    expect(ranges).toHaveLength(1);
  });

  test("다른 오류와 얻지 못한 건수는 던진다", async () => {
    await expect(read(fake(fail("42P01")).query, 2)).rejects.toThrow("42P01");
    await expect(read(fake(fail("PGRST103")).query, 1)).rejects.toThrow("목록");
    await expect(read(fake(ok([1], null)).query, 1)).rejects.toThrow("목록");
    const retried = fake(fail("PGRST103"), fail("PGRST103"));
    await expect(read(retried.query, 2)).rejects.toThrow("PGRST103");
  });
});
