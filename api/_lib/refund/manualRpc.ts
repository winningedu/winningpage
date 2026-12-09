// 수동처리 환불 DB 함수 호출과 오류 매핑. 생성 타입(src/types/database.types.ts)은 gen:types 로만 만들고 손으로 고치지 않으며 아직 이 함수들을 모른다.
// 그래서 rpc 경계에서만 타입을 풀고, 돌려받은 값은 호출하는 쪽이 zod 로 검증한다. gen:types 를 돌린 뒤에는 client.rpc 를 바로 부르도록 바꾼다.

import type { PostgrestError } from "@supabase/supabase-js";
import { ProblemError } from "../hono/problem.js";

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  code: string;
  message: string;
}

export interface RpcOutcome {
  data: unknown;
  error: Pick<PostgrestError, "code" | "message"> | null;
}

interface RpcClient {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<RpcOutcome>;
}

export function manualRpc(
  client: unknown,
  name: string,
  args: Record<string, unknown>,
): PromiseLike<RpcOutcome> {
  return (client as RpcClient).rpc(name, args);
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
  WC130: {
    status: 400,
    code: "WC130",
    message: "송금증 또는 송금 내역을 입력해주세요.",
  },
  WC141: {
    status: 409,
    code: "WC141",
    message: "창을 다시 열어 주세요.",
  },
  WC142: {
    status: 409,
    code: "WC142",
    message: "매출취소된 주문입니다. 창을 다시 열어 주세요.",
  },
  WC143: {
    status: 409,
    code: "WC143",
    message:
      '이 주문에 처리 중인 수동처리가 있습니다. "처리 중"에서 마무리해 주세요.',
  },
  WC144: {
    status: 409,
    code: "WC144",
    message:
      "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
  },
  WC153: {
    status: 404,
    code: "WC153",
    message: "수동처리 환불을 찾을 수 없습니다.",
  },
  WC154: {
    status: 409,
    code: "WC154",
    message:
      "지금 상태에서는 이 처리를 할 수 없습니다. 목록을 새로 불러와 주세요.",
  },
  WC145: {
    status: 400,
    code: "WC145",
    message: "환불 금액은 1원 이상이어야 합니다.",
  },
  WC146: {
    status: 409,
    code: "WC146",
    message: "결제한 회원의 시간대가 없어 수동처리할 수 없습니다.",
  },
  WC147: {
    status: 400,
    code: "WC147",
    message:
      "오늘보다 뒤의 날이거나 결제일보다 앞선 날은 요청일로 받을 수 없습니다.",
  },
  WC148: {
    status: 400,
    code: "WC148",
    message: "환불 사유는 1자 이상 200자 이하로 적어 주세요.",
  },
  WC149: {
    status: 400,
    code: "WC149",
    message: "환불 종류, 방법, 고른 항목이 맞지 않습니다.",
  },
  WC150: {
    status: 400,
    code: "WC150",
    message: "환불할 항목을 하나 이상 골라 주세요.",
  },
  WC151: {
    status: 400,
    code: "WC151",
    message:
      "가상계좌 결제의 카드취소는 환불 계좌의 은행, 계좌번호, 예금주가 모두 필요합니다.",
  },
  WC152: {
    status: 409,
    code: "WC152",
    message:
      "학부모 명의 계좌는 결제사 취소로 처리할 수 없습니다. 현금 환급으로 처리해 주세요.",
  },
  WC158: {
    status: 409,
    code: "WC158",
    message: "결제사가 아직 처리 중입니다. 잠시 뒤 다시 확인해 주세요.",
  },
  WC157: {
    status: 409,
    code: "WC157",
    message: "이용권이 남은 항목이 없어 법정대리인 취소를 할 수 없습니다.",
  },
};

export function throwManualRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("manual refund rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}
