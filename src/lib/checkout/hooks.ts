// 결제 요청 응답(수락, 반려)의 서버 호출(/api/checkout/respond-enrollment). 결제 화면(수락)과 학부모 결제 요청 모달(반려)이 같이 쓴다.
// 수락은 쿠폰을 확정하므로 Idempotency-Key 를 싣는다. 사용자 행동 하나에 키 하나이고, 실패한 같은 요청은 같은 키로 다시 보낸다(@/lib/http/idempotency).

import { useMutation } from "@tanstack/react-query";
import {
  type respondEnrollmentBody,
  respondEnrollmentResponse,
} from "@winning/shared/checkout/respond-enrollment.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";

const respondKey = idempotencyKey();

export function useRespondEnrollment() {
  return useMutation({
    mutationFn: async (json: z.input<typeof respondEnrollmentBody>) => {
      const path = "checkout/respond-enrollment";
      const { headers, done } = respondKey.start(path, json);
      try {
        const result = await api
          .post(path, { json, headers })
          .json(respondEnrollmentResponse);
        done();
        return result;
      } catch (error) {
        // 서버는 5xx 도 끝난 결과로 24시간 저장해 같은 키에 그대로 돌려준다. 응답을 받았으면 키를 풀어
        // 다시 시도가 라우트를 다시 돌게 한다(상태 검사가 두 번째 줄이다). 응답을 못 받은 재전송만 같은 키다.
        if (error instanceof ApiError && error.status !== null) done();
        throw error;
      }
    },
  });
}
