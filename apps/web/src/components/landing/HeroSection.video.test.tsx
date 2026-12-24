// 작은 배너의 유튜브 링크는 유튜브로 옮겨 가지 않고 랜딩 위 영상 창에서 재생한다.
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import HeroSection from "@/components/landing/HeroSection";

const VIDEO_URL = "https://youtu.be/abcDEF12345";

const videoSlide = {
  id: "s1",
  title: "설명회 영상",
  image_url: "/s1.png",
  link_url: VIDEO_URL,
};

function renderHero(props: React.ComponentProps<typeof HeroSection>) {
  return render(
    <MemoryRouter>
      <HeroSection {...props} />
    </MemoryRouter>,
  );
}

const playButton = () =>
  screen.getByRole("button", { name: "설명회 영상 영상 재생" });

describe("HeroSection 작은 배너 유튜브 재생", () => {
  it("유튜브 장은 링크가 아닌 버튼이고 누르면 배너 제목의 영상 창이 열린다", async () => {
    renderHero({ sideBanners: [videoSlide] });
    expect(screen.queryByRole("link")).toBeNull();

    fireEvent.click(playButton());

    expect(
      await screen.findByRole("dialog", { name: "설명회 영상" }),
    ).toBeInTheDocument();
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain(
      "abcDEF12345",
    );
  });
});
