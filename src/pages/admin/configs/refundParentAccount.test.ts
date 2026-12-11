import { expect, test } from "vitest";
import { revenueConfigs } from "@/pages/admin/configs/revenue";

interface Column {
  key: string;
  label: string;
  type?: string;
}

test("환불 신청 내역 목록에 학부모 명의 계좌 칸이 있다", () => {
  const columns = (revenueConfigs.refundRequests as { columns: Column[] })
    .columns;
  expect(columns).toContainEqual({
    key: "account_parent_named",
    label: "학부모 명의 계좌",
    type: "yesNo",
  });
});
