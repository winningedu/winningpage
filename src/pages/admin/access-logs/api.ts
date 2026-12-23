// 개인정보 접근 로그 화면의 데이터 호출. teachers 가 클라이언트에 막혀 있어 /api/admin/access-logs 로만 읽는다.

import { queryOptions } from "@tanstack/react-query";
import { addDaysYmd, dayStartUtc } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import {
  type AccessLogKind,
  accessLogPageSchema,
} from "@winning/shared/access-log/contract.js";
import { api } from "@/lib/http/client";
import type { AccessLogFilter } from "@/pages/admin/access-logs/types";

export type { AccessLogEntry } from "@winning/shared/access-log/contract.js";

export function accessLogsQueryOptions(filter: AccessLogFilter) {
  return queryOptions({
    queryKey: ["admin", "access-logs", filter],
    queryFn: ({ signal }) => {
      const searchParams: Record<string, string> = {
        page: String(filter.page),
      };
      if (filter.tenantCode) searchParams.tenantCode = filter.tenantCode;
      // 화면의 날짜는 브라우저 시간대의 하루다. 서버에는 from 포함, to 미포함인 ISO Z 시각으로 보낸다.
      const tz = browserTimeZone();
      if (filter.from) searchParams.from = dayStartUtc(filter.from, tz);
      if (filter.to)
        searchParams.to = dayStartUtc(addDaysYmd(filter.to, 1), tz);
      if (filter.kind) searchParams.kind = filter.kind;
      return api
        .get("admin/access-logs", { searchParams, signal })
        .json(accessLogPageSchema);
    },
  });
}
