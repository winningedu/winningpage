// 카카오 안내: 돌아온 화면에 한 번 보이고, 새로고침해도 다시 뜨지 않는다.
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import KakaoNotice from "@/components/kakao/KakaoNotice";

function StateProbe() {
  return <p data-testid="state">{JSON.stringify(useLocation().state)}</p>;
}

describe("KakaoNotice", () => {
  it("안내를 읽은 뒤 기록의 state 에서 지워 새로고침에 다시 뜨지 않고, 이번 방문에는 그대로 보인다", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/login",
            state: { kakaoNotice: "cancelled", keep: 1 },
          },
        ]}
      >
        <KakaoNotice />
        <StateProbe />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("state")).toHaveTextContent('{"keep":1}'),
    );
    expect(screen.getByText("카카오 로그인을 취소했어요.")).toBeInTheDocument();
  });
});
