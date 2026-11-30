import type { AccessLogKind } from "../../../../shared/access-log/contract.js";

/** 접근 로그 화면의 필터. 날짜는 브라우저 시간대의 YYYY-MM-DD 다. */
export interface AccessLogFilter {
  tenantCode: string;
  from: string;
  to: string;
  kind: AccessLogKind | "";
  page: number;
}
