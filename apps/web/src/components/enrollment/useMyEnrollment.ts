import { useQuery } from "@tanstack/react-query";
import { meResponse } from "@winning/shared/enrollment/me.js";
import { useCallback } from "react";
import { requireSession } from "@/components/enrollment/requireSession";
import type { MyEnrollmentState } from "@/components/enrollment/types";
import { site } from "@/config/site";
import { api } from "@/lib/http/client";
import { currentEntry } from "@/lib/premium-entry/state";

export type { MyEnrollmentState };

/** 학적 기능이 켜진 사이트에서만 올해 학적을 읽는다. 읽기 전이나 실패면 data 는 null. */
export function useMyEnrollment(): MyEnrollmentState {
  const query = useQuery({
    queryKey: ["enrollment", "me"],
    // 진입 중에는 읽지 않는다. 이 라우트는 컨설턴트 본인의 학적을 답한다.
    enabled: site.features.studentEnrollment && currentEntry() === null,
    // 불러오지 못하면 화면은 아무것도 그리지 않는다. 다시 시도는 reload 만 한다.
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      await requireSession();
      return api.get("enrollment/me", { signal }).json(meResponse);
    },
  });
  const { refetch } = query;

  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return { data: query.isError ? null : (query.data ?? null), reload };
}
