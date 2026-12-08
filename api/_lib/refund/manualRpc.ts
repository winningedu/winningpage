// 수동처리 환불 DB 함수 호출. 생성 타입(src/types/database.types.ts)은 gen:types 로만 만들고 손으로 고치지 않으며 아직 이 함수들을 모른다.
// 그래서 rpc 경계에서만 타입을 풀고, 돌려받은 값은 호출하는 쪽이 zod 로 검증한다. gen:types 를 돌린 뒤에는 이 파일을 지우고 client.rpc 를 바로 부른다.

import type { PostgrestError } from "@supabase/supabase-js";

export interface RpcResult {
  data: unknown;
  error: Pick<PostgrestError, "code" | "message"> | null;
}

interface RpcClient {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;
}

export function manualRpc(
  client: unknown,
  name: string,
  args: Record<string, unknown>,
): PromiseLike<RpcResult> {
  return (client as RpcClient).rpc(name, args);
}
