// 환불 신청 내역 맨 위의 대기, 완료 상태 박스(REV-02#3.4). 검색어와 상태 필터를 따르지 않는 전체 건수이고 눌러서 거르지 않는다.

import { useQuery } from "@tanstack/react-query";
import { refundCountsQuery } from "@/pages/admin/revenue/refundApi";

export default function RefundStatusBoxes() {
  const { data, isError } = useQuery(refundCountsQuery);
  if (isError) {
    return (
      <p role="alert" className="mb-6 text-sm font-semibold text-red-600">
        환불 건수를 불러오지 못했어요.
      </p>
    );
  }
  if (!data) return null;
  return (
    <div className="mb-6 grid grid-cols-2 gap-3">
      {[
        { label: "대기", count: data.waiting },
        { label: "완료", count: data.completed },
      ].map(({ label, count }) => (
        <p
          key={label}
          className="min-w-0 bg-white px-4 py-5 text-base font-semibold shadow-sm sm:px-6 sm:text-xl"
        >
          {`${label} ${count.toLocaleString()}건`}
        </p>
      ))}
    </div>
  );
}
