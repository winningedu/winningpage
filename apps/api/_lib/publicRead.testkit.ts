// 공개 읽기 라우트 테스트용 가짜 Supabase. 호출한 필터를 그대로 기록해 "활성 행만, 이 정렬로" 를 단언한다.

export interface RecordedQuery {
  table: string;
  calls: [method: string, ...args: unknown[]][];
}

export function createRecordingDb(
  results: Record<string, { data: unknown; error?: unknown }>,
) {
  const queries: RecordedQuery[] = [];
  const rpcCalls: { name: string; args: unknown }[] = [];
  const client = {
    from(table: string) {
      const query: RecordedQuery = { table, calls: [] };
      queries.push(query);
      const result = results[table] ?? { data: [] };
      const done = () => ({ data: result.data, error: result.error ?? null });
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "ilike", "order", "limit"]) {
        chain[method] = (...args: unknown[]) => {
          query.calls.push([method, ...args]);
          return chain;
        };
      }
      chain.maybeSingle = async () => {
        query.calls.push(["maybeSingle"]);
        const data = Array.isArray(result.data)
          ? (result.data[0] ?? null)
          : result.data;
        return { data, error: result.error ?? null };
      };
      chain.single = async () => {
        query.calls.push(["single"]);
        const data = Array.isArray(result.data)
          ? (result.data[0] ?? null)
          : result.data;
        return { data, error: result.error ?? null };
      };
      // await 로 결과를 받는 supabase-js 빌더 흉내(thenable). then 키는 리터럴로 적지 않는다(noThenProperty).
      Reflect.set(
        chain,
        "then",
        (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(done()).then(resolve, reject),
      );
      return chain;
    },
    async rpc(name: string, args: unknown) {
      rpcCalls.push({ name, args });
      return { data: 7, error: null };
    },
  };
  return { client, queries, rpcCalls };
}

/** 기록에서 (method, args...) 호출이 있는지. */
export function hasCall(
  query: RecordedQuery | undefined,
  ...expected: unknown[]
): boolean {
  return (query?.calls ?? []).some(
    (call) => JSON.stringify(call) === JSON.stringify(expected),
  );
}
