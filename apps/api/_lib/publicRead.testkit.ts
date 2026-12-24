// 공개 읽기 라우트 테스트용 가짜 Supabase. 호출한 필터를 그대로 기록해 "활성 행만, 이 정렬로" 를 단언한다.

export interface RecordedQuery {
  table: string;
  calls: [method: string, ...args: unknown[]][];
}

interface FakeResult {
  data: unknown;
  error?: unknown;
  count?: number;
}

export function createRecordingDb(
  // 함수면 걸린 조건을 보고 답한다(같은 표를 조건만 바꿔 여러 번 읽는 라우트용).
  results: Record<string, FakeResult | ((query: RecordedQuery) => FakeResult)>,
) {
  const queries: RecordedQuery[] = [];
  const rpcCalls: { name: string; args: unknown }[] = [];
  const client = {
    from(table: string) {
      const query: RecordedQuery = { table, calls: [] };
      queries.push(query);
      const entry = results[table] ?? { data: [] };
      // 조건은 체인이 끝난 뒤에 알 수 있어 결과를 읽을 때 정한다.
      const read = () => (typeof entry === "function" ? entry(query) : entry);
      const done = () => {
        const { data, error, count } = read();
        return { data, error: error ?? null, count: count ?? null };
      };
      const chain: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "in",
        "ilike",
        "order",
        "limit",
        "range",
      ]) {
        chain[method] = (...args: unknown[]) => {
          query.calls.push([method, ...args]);
          return chain;
        };
      }
      chain.maybeSingle = async () => {
        query.calls.push(["maybeSingle"]);
        const result = read();
        const data = Array.isArray(result.data)
          ? (result.data[0] ?? null)
          : result.data;
        return { data, error: result.error ?? null };
      };
      chain.single = async () => {
        query.calls.push(["single"]);
        const result = read();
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
