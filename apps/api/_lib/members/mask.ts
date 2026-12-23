// 회원 연락처에서 가릴 칸(A3). 목록과 상세 응답에 쓴다.

import { maskRow } from "@winning/core/privacy/mask.js";

export const maskMember = <Row extends object>(row: Row): Row =>
  maskRow(row, {
    phone: "phone",
    landline: "phone",
    guardian_phone: "phone",
    email: "email",
  });
