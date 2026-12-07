// 결제 요청 응답(수락, 반려)의 서버 호출(/api/checkout/respond-enrollment). 결제 화면(수락)과 학부모 결제 요청 모달(반려)이 같이 쓴다.
// 수락은 쿠폰을 확정하므로 Idempotency-Key 를 싣는다. 사용자 행동 하나에 키 하나이고, 실패한 같은 요청은 같은 키로 다시 보낸다(@/lib/http/idempotency).

import { useMutation } from "@tanstack/react-query";
import type { z } from "zod";
import {
  type respondEnrollmentBody,
  respondEnrollmentResponse,
} from "../../../shared/checkout/respond-enrollment.js";
import { api } from "../http/client";
import { idempotencyKey } from "../http/idempotency";

const respondKey = idempotencyKey();

export function useRespondEnrollment() {
  return useMutation({
    mutationFn: async (json: z.input<typeof respondEnrollmentBody>) => {
      const path = "checkout/respond-enrollment";
      const { headers, done } = respondKey.start(path, json);
      const result = await api
        .post(path, { json, headers })
        .json(respondEnrollmentResponse);
      done();
      return result;
    },
  });
}
