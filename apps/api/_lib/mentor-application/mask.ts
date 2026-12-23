// 멘토 신청 응답의 연락처 가림(REV-01#16.3). 원본은 contact 와 export 만 준다.

import { maskRow } from "@winning/core/privacy/mask.js";

export const maskApplication = <Row extends object>(row: Row): Row =>
  maskRow(row, { phone: "phone", email: "email" });
