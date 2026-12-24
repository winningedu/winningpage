// 결제 내역 읽기 실패 안내. 학생과 학부모 결제 탭이 빈 상태 대신 보여준다.
export default function PaymentsLoadError() {
  return (
    <p className="mt-6 rounded-lg bg-[#FCEAEE] px-4 py-3 text-[0.8125rem] text-[#D6336C]">
      결제 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
    </p>
  );
}
