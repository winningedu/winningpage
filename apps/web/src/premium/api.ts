// 프리미엄 회원 판정과 상담 요청의 서버 호출(/api/premium/*).

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import {
  premiumAccessSchema,
  premiumConsultRequestSchema,
} from "@winning/shared/premium/access.js";
import { premiumNotificationListSchema } from "@winning/shared/premium/notification.js";
import { popupsResponse } from "@winning/shared/site/popups.js";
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

export function usePremiumNotifications(
  userId: string | undefined,
  page: number,
) {
  return useQuery({
    queryKey: ["premium", "notifications", userId, page],
    queryFn: ({ signal }) =>
      api
        .get(`premium/notifications?page=${page}`, { signal })
        .json(premiumNotificationListSchema),
    enabled: !!userId,
    placeholderData: keepPreviousData,
  });
}

/** 팝업 응답은 역할마다 달라 키에 회원을 넣는다. userId 가 없으면 부르지 않는다. */
export function usePremiumPopups(userId: string | undefined, today: string) {
  return useQuery({
    queryKey: ["premium", "popups", userId, today],
    queryFn: ({ signal }) =>
      api
        .get("site/popups", {
          searchParams: { today, site: "premium" },
          signal,
        })
        .json(popupsResponse),
    enabled: !!userId,
    refetchOnWindowFocus: false,
    retry: false,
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

const optionKey = idempotencyKey();

export function useRequestOptionConsult() {
  return useMutation({
    mutationFn: async (item: string) => {
      const path = "premium/consult-request/option";
      const json = { item };
      const { headers, done } = optionKey.start(path, json);
      const result = await api
        .post(path, { headers, json })
        .json(premiumConsultRequestSchema);
      done();
      return result;
    },
  });
}
