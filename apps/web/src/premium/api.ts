// 프리미엄 회원 판정과 재등록 상담 요청의 서버 호출(/api/premium/*).

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  premiumAccessSchema,
  premiumConsultRequestSchema,
} from "@winning/shared/premium/access.js";
import { api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";

export function usePremiumAccess(userId: string | undefined) {
  return useQuery({
    queryKey: ["premium", "access", userId],
    queryFn: ({ signal }) =>
      api.get("premium/access", { signal }).json(premiumAccessSchema),
    enabled: !!userId,
  });
}

// 실패해도 키를 버리지 않는다. 쓰였는지 모르는 요청을 같은 키로 다시 보내야 두 번 생기지 않는다.
const consultKey = idempotencyKey();

export function useRequestConsult() {
  return useMutation({
    mutationFn: async () => {
      const path = "premium/consult-request";
      const { headers, done } = consultKey.start(path, null);
      const result = await api
        .post(path, { headers })
        .json(premiumConsultRequestSchema);
      done();
      return result;
    },
  });
}
