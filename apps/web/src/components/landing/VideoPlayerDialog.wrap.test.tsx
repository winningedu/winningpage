import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import VideoPlayerDialog from "@/components/landing/VideoPlayerDialog";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("VideoPlayerDialog 긴 제목", () => {
  it("제목이 min-w-0 break-words 다", () => {
    render(
      <VideoPlayerDialog
        open
        onOpenChange={vi.fn()}
        videoId="abcDEF12345"
        title={LONG}
      />,
    );

    expect(screen.getByRole("dialog", { name: LONG })).toBeInTheDocument();
    expect(
      screen.getByText(LONG, { selector: "#video-player-title" }),
    ).toHaveClass("min-w-0", "break-words");
  });
});
