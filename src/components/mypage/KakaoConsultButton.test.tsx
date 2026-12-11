import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import KakaoConsultButton from "@/components/mypage/KakaoConsultButton";
import { trackEvent } from "@/lib/analytics";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

describe("KakaoConsultButton", () => {
  it("모바일에서도 보이도록 래퍼에 hidden 없이 작은 inset과 lg inset을 둔다", () => {
    render(<KakaoConsultButton />);

    const wrapper = screen.getByRole("link", { name: /카카오톡 상담하기/ })
      .parentElement as HTMLElement;

    expect(wrapper).not.toHaveClass("hidden");
    expect(wrapper).toHaveClass(
      "bottom-4",
      "right-4",
      "lg:bottom-perf-inset",
      "lg:right-25",
    );
  });

  it("말풍선은 lg 미만에서 숨긴다", () => {
    render(<KakaoConsultButton />);

    const bubble = screen.getByText("궁금한 점은 카카오톡으로 바로 물어보세요");

    expect(bubble).toHaveClass("hidden", "lg:block");
  });

  it("상담하기를 누르면 kakao_inquiry_click을 mypage로 보낸다", () => {
    render(<KakaoConsultButton />);

    fireEvent.click(screen.getByRole("link", { name: /카카오톡 상담하기/ }));

    expect(trackEvent).toHaveBeenCalledWith("kakao_inquiry_click", {
      location: "mypage",
    });
  });
});
