import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import ServiceCard from "@/components/mypage/ServiceCard";

afterEach(cleanup);

describe("ServiceCard 좁은 화면", () => {
  it("서비스명과 메타 한글 문구가 글자 중간에서 끊기지 않게 break-keep 을 쓴다", () => {
    render(
      <MemoryRouter>
        <ServiceCard
          card={{
            id: "c1",
            serviceName: "학습 진단 서비스",
            statusLabel: "이용중",
            isOngoing: true,
            progressPercent: 40,
            metaLeft: "이용기간 2026.12.01 부터",
            metaRight: "남은 기간 12일",
            actions: [],
            paymentCount: 2,
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("학습 진단 서비스")).toHaveClass("break-keep");
    expect(screen.getByText("이용기간 2026.12.01 부터")).toHaveClass(
      "break-keep",
    );
    expect(screen.getByText("남은 기간 12일")).toHaveClass("break-keep");
  });
});
