// 작은 배너의 유튜브 링크는 유튜브로 옮겨 가지 않고 랜딩 위 영상 창에서 재생한다.
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("새 창 열기가 켜진 유튜브 장도 영상 창에서 재생한다", async () => {
    renderHero({ sideBanners: [{ ...videoSlide, open_new_window: true }] });
    expect(screen.queryByRole("link")).toBeNull();

    fireEvent.click(playButton());

    expect(
      await screen.findByRole("dialog", { name: "설명회 영상" }),
    ).toBeInTheDocument();
  });

  it("8px 넘게 끈 뒤의 클릭은 영상 창을 열지 않는다", () => {
    renderHero({ sideBanners: [videoSlide] });
    const button = playButton();

    fireEvent.pointerDown(button, { clientX: 100 });
    fireEvent.pointerMove(button, { clientX: 80 });
    fireEvent.pointerUp(button, { clientX: 80 });
    fireEvent.click(button);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("유튜브 영상이 아닌 링크와 채널 주소는 링크 그대로다", () => {
    renderHero({
      sideBanners: [
        {
          id: "s1",
          title: "안내",
          image_url: "/s1.png",
          link_url: "https://example.com/notice",
          open_new_window: true,
        },
        {
          id: "s2",
          title: "채널",
          image_url: "/s2.png",
          link_url: "https://www.youtube.com/@winning",
        },
      ],
    });

    const notice = screen.getByRole("link", { name: "안내" });
    expect(notice).toHaveAttribute("href", "https://example.com/notice");
    expect(notice).toHaveAttribute("target", "_blank");
    expect(notice).toHaveAttribute("rel", "noopener noreferrer");
    const channel = screen.getByRole("link", {
      name: "채널",
      hidden: true,
    });
    expect(channel).toHaveAttribute("href", "https://www.youtube.com/@winning");
    expect(channel).not.toHaveAttribute("target");
    expect(channel).not.toHaveAttribute("rel");
    expect(screen.queryByRole("button", { name: /영상 재생/ })).toBeNull();
  });

  it("큰 배너의 유튜브 링크는 링크 그대로다", () => {
    renderHero({
      banners: [
        {
          id: "m1",
          title: "큰 배너",
          image_url: "/m1.png",
          link_url: VIDEO_URL,
        },
      ],
    });

    expect(screen.getByRole("link", { name: "큰 배너" })).toHaveAttribute(
      "href",
      VIDEO_URL,
    );
    expect(screen.queryByRole("button", { name: /영상 재생/ })).toBeNull();
  });
});

describe("HeroSection 영상 재생 중 자동 전환", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const banners = [
    { id: "m1", image_url: "/m1.png", display_seconds: 3 },
    { id: "m2", image_url: "/m2.png", display_seconds: 3 },
  ];
  const sideBanners = [
    { ...videoSlide, display_seconds: 3 },
    { id: "s2", title: "이벤트 2", image_url: "/s2.png", display_seconds: 3 },
  ];
  const dots = () =>
    [/번째 메인 배너로 이동/, /^\d번째 배너로 이동/].map((name) =>
      screen.getAllByRole("button", { name, hidden: true }),
    );
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it.each([
    ["함께 넘어가는 배너", true],
    ["따로 넘어가는 배너", false],
  ])("%s: 영상이 열린 동안 멈추고 닫으면 다시 넘어간다", (_, syncedSlides) => {
    vi.useFakeTimers();
    renderHero({ banners, sideBanners, syncedSlides });

    fireEvent.click(playButton());
    advance(10_000);
    for (const [first] of dots()) {
      expect(first).toHaveAttribute("aria-current", "true");
    }

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    advance(3000);
    for (const [, second] of dots()) {
      expect(second).toHaveAttribute("aria-current", "true");
    }
  });
});
