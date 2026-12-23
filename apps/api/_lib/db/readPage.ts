import { must, mustHave } from "#api/_lib/db/must.js";

interface QueryResult {
  data: unknown;
  error: { code?: string; message: string } | null;
  count: number | null;
}

/** PostgREST: 요청한 범위가 결과 끝을 넘었다. */
const OUT_OF_RANGE = "PGRST103";

/** 한 쪽을 읽는다. query 는 count: "exact" 조회를 부를 때마다 새로 만들어야 한다. */
export async function readPage<Item>(
  query: (from: number, to: number) => PromiseLike<QueryResult>,
  page: number,
  pageSize: number,
  what: string,
): Promise<{ items: Item[]; total: number }> {
  const from = (page - 1) * pageSize;
  let result = await query(from, from + pageSize - 1);
  const pastEnd =
    page > 1 &&
    (result.error
      ? result.error.code === OUT_OF_RANGE
      : (result.data as Item[]).length === 0);
  // 끝을 넘은 쪽에서는 건수를 못 받을 수 있어 첫 행 범위로 다시 읽는다.
  if (pastEnd) result = await query(0, 0);
  const items = must(result, what) as Item[];
  return {
    items: pastEnd ? [] : items,
    total: mustHave(result.count, what),
  };
}
