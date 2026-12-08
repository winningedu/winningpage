// 수동처리 환불 DB 함수 호출과 오류 매핑. 생성 타입(src/types/database.types.ts)은 gen:types 로만 만들고 손으로 고치지 않으며 아직 이 함수들을 모른다.
// 그래서 rpc 경계에서만 타입을 풀고, 돌려받은 값은 호출하는 쪽이 zod 로 검증한다. gen:types 를 돌린 뒤에는 client.rpc 를 바로 부르도록 바꾼다.

import type { PostgrestError } from "@supabase/supabase-js";
import { ProblemError } from "../hono/problem.js";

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

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  code: string;
  message: string;
}

// 함수가 던지는 SQLSTATE 와 화면에 보일 문구. 여기 없는 오류는 500 으로 둔다(내부 정보가 섞일 수 있다).
const RPC_ERRORS: Record<string, RpcProblem> = {
  "42501": {
    status: 403,
    code: "FORBIDDEN",
    message: "관리자만 처리할 수 있어요.",
  },
  WC010: {
    status: 404,
    code: "ORDER_NOT_FOUND",
    message: "주문을 찾을 수 없습니다.",
  },
  WC146: {
    status: 409,
    code: "WC146",
    message: "결제한 회원의 시간대가 없어 수동처리할 수 없습니다.",
  },
};

export function throwManualRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("manual refund rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}
