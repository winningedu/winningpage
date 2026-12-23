// 특허 배지 왼쪽 선: 스쿨멘토는 헤더 로고와 같은 좌우 패딩을 쓰고, 위닝은 지금 그대로다.
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { HEADER_PAD_X } from "@/components/b2b/navGrid";
import PatentBadge from "@/components/landing/PatentBadge";

const state = vi.hoisted(() => ({ b2b: true }));

vi.mock("@/config/site", () => ({
  site: {
    features: {
      get b2bMenu() {
        return state.b2b;
      },
    },
  },
}));

function renderWrapper() {
  return render(<PatentBadge />).container.firstElementChild as HTMLElement;
}

describe("PatentBadge 좌우 패딩", () => {
  beforeEach(() => {
    state.b2b = true;
  });

  test("스쿨멘토는 헤더와 같은 패딩 값을 같은 중단점에서 쓴다", () => {
    const wrapper = renderWrapper();

    expect(wrapper).toHaveClass("px-8", "nav:px-(--header-pad-x)");
    expect(wrapper.style.getPropertyValue("--header-pad-x")).toBe(HEADER_PAD_X);
    expect(wrapper.className).not.toContain("desktop:px-");
  });

  test("위닝은 기존 컨테이너 폭과 패딩을 그대로 쓴다", () => {
    state.b2b = false;
    const wrapper = renderWrapper();

    expect(wrapper).toHaveClass(
      "mx-auto",
      "max-w-[120rem]",
      "px-8",
      "2xl:px-30",
    );
    expect(wrapper.style.getPropertyValue("--header-pad-x")).toBe("");
  });
});
