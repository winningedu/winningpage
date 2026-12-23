// 테스트가 기간 선택 팝업으로 직접설정 기간을 고르는 손동작. 화면 테스트 셋이 같이 쓴다.

import { fireEvent, screen } from "@testing-library/react";
import { dayLabel } from "@/pages/admin/revenue/periodRange";

/** 기간 칸을 열고 직접설정에서 from, to 를 고른다. 확인은 누르지 않는다. */
export function choosePeriod(from: string, to: string) {
  fireEvent.click(screen.getByRole("button", { name: /^기간 선택/ }));
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  for (const ymd of [from, to]) {
    // 보이는 두 달에 없으면 앞 달로 넘긴다.
    while (!screen.queryByRole("button", { name: dayLabel(ymd) }))
      fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    fireEvent.click(screen.getByRole("button", { name: dayLabel(ymd) }));
  }
}
