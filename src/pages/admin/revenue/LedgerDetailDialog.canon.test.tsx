// 환불 처리 대장 상세 모달이 기획 문서 줄(REV-04#6.2)의 칸을 모두 보이는지 확인한다.

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { afterEach, expect, test } from "vitest";
import LedgerDetailDialog from "@/pages/admin/revenue/LedgerDetailDialog";

afterEach(cleanup);

const ROW = {
  source: "request",
  processed_at: "2026-12-05T01:00:00Z",
  student_name: "김학생",
  program_name: "학습진단 1개월",
  tenant_name: "윙스쿨",
  paid_amount: 8000,
  refund_amount: 6000,
  refund_method: "현금",
  processed_by_name: "박담당",
  reason_label: "단순 변심",
  status: "completed",
  transaction_key: "toss-key-1",
  transfer_proof: "송금확인증 1234",
  admin_memo: "계좌 확인 완료",
};

/** 상세 모달의 칸 이름과 값을 위에서 아래로 읽는다. */
function shown() {
  const dialog = screen.getByRole("dialog", { name: "상세 정보" });
  return [...dialog.querySelectorAll("dl > div")].map((line) => [
    line.querySelector("dt")?.textContent,
    line.querySelector("dd")?.textContent,
  ]);
}

test("처리일부터 상태까지 열 칸을 대장 줄의 값으로 보인다", () => {
  render(<LedgerDetailDialog row={ROW} onClose={() => {}} />);

  expect(shown().slice(0, 10)).toEqual([
    ["처리일", formatDateTimeDotted(ROW.processed_at)],
    ["수강자명", "김학생"],
    ["프로그램", "학습진단 1개월"],
    ["소속코드", "윙스쿨"],
    ["납부금액", "8,000원"],
    ["환불금액", "6,000원"],
    ["환불방법", "현금"],
    ["처리자", "박담당"],
    ["사유", "단순 변심"],
    ["상태", expect.any(String)],
  ]);
});

test("결제사 거래번호와 송금 증빙은 있을 때만 보인다", () => {
  const { unmount } = render(
    <LedgerDetailDialog row={ROW} onClose={() => {}} />,
  );
  expect(shown()).toEqual(
    expect.arrayContaining([
      ["결제사 거래번호", "toss-key-1"],
      ["송금 증빙", "송금확인증 1234"],
    ]),
  );
  unmount();

  render(
    <LedgerDetailDialog
      row={{ ...ROW, transaction_key: null, transfer_proof: null }}
      onClose={() => {}}
    />,
  );
  const labels = shown().map(([label]) => label);
  expect(labels).not.toContain("결제사 거래번호");
  expect(labels).not.toContain("송금 증빙");
});

test("신청에서 온 줄은 그 신청의 관리자 메모를 처리 메모로 보인다", () => {
  render(<LedgerDetailDialog row={ROW} onClose={() => {}} />);

  expect(shown()).toContainEqual(["처리 메모", "계좌 확인 완료"]);
});

test("메모가 없는 줄에는 처리 메모 칸이 없다", () => {
  render(
    <LedgerDetailDialog
      row={{ ...ROW, source: "manual", admin_memo: null }}
      onClose={() => {}}
    />,
  );

  expect(shown().map(([label]) => label)).not.toContain("처리 메모");
});

test("REV-02#1.18 지연배상금을 보낸 줄은 금액, 송금일, 가린 계좌, 처리자를 보인다", () => {
  render(
    <LedgerDetailDialog
      row={{
        ...ROW,
        late_compensation: {
          amount: 411,
          late_days: 10,
          counted_through: "2026-12-14",
          sent_at: "2026-12-15T01:00:00Z",
          bank: "국민",
          account_masked: "**********1234",
          holder: "홍길동",
          by_name: "정산담당",
        },
      }}
      onClose={() => {}}
    />,
  );

  expect(shown()).toEqual(
    expect.arrayContaining([
      ["지연배상금", "411원"],
      ["지연배상금 송금일", formatDateTimeDotted("2026-12-15T01:00:00Z")],
      ["지연배상금 받은 계좌", "국민 **********1234 홍길동"],
      ["지연배상금 처리자", "정산담당"],
    ]),
  );
  // 환불금액 칸은 지연배상금과 따로다.
  expect(shown()).toContainEqual(["환불금액", "6,000원"]);
});

test("REV-02#1.18 지연배상금이 없는 줄에는 그 칸이 없다", () => {
  render(
    <LedgerDetailDialog
      row={{ ...ROW, late_compensation: null }}
      onClose={() => {}}
    />,
  );

  expect(shown().map(([label]) => label)).not.toContain("지연배상금");
});
