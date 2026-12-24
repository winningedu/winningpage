import "@testing-library/jest-dom/vitest";
// OverlayScrollbars cascade-layer 버그 — apps/web/src/index.css가 overlayscrollbars.css를
// @layer 없이 import해 `[data-overlayscrollbars]{position:relative}`가 Tailwind v4
// @layer utilities의 absolute를 항상 이긴다(unlayered > layered). ScrollArea 루트에
// 직접 absolute 포지셔닝을 걸면 무시되고 목록이 정상 흐름에 남아 아래로 밀린다 —
// 포지셔닝은 ScrollArea 밖의 plain wrapper가 맡아야 한다.
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import UniversitySelect from "@/components/goal/onboarding/UniversitySelect";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const respond = (byPath: Record<string, unknown>) =>
  mocks.get.mockImplementation((path: string) => ({
    json: async () => byPath[path] ?? { items: [] },
  }));

beforeEach(() => {
  mocks.get.mockReset();
  respond({});
});

describe("UniversitySelect 드롭다운 위치", () => {
  it("listbox는 absolute 포지셔닝 wrapper 안에 있고, ScrollArea 자신에는 absolute가 없다", () => {
    render(
      <UniversitySelect
        target="upper"
        value={{ university: "", department: "" }}
        onChange={vi.fn()}
      />,
      { wrapper: QueryTestProvider },
    );

    fireEvent.focus(screen.getByRole("combobox", { name: "상한 목표 대학교" }));

    const listbox = screen.getByRole("listbox");
    const scrollAreaRoot = listbox.closest('[data-slot="scroll-area"]');
    expect(scrollAreaRoot).not.toBeNull();
    expect(scrollAreaRoot?.className).not.toMatch(/\babsolute\b/);

    // 포지셔닝 클래스(absolute + top-[calc(...)])는 ScrollArea 밖의 별도 wrapper에 있어야
    // OverlayScrollbars의 `[data-overlayscrollbars]{position:relative}`(unlayered)에
    // 덮이지 않는다.
    const positionedWrapper = scrollAreaRoot?.parentElement;
    expect(positionedWrapper?.className).toMatch(/\babsolute\b/);
    expect(positionedWrapper?.hasAttribute("data-overlayscrollbars")).toBe(
      false,
    );
  });
});

describe("UniversitySelect 읽기", () => {
  it("입력을 디바운스한 뒤 검색하고 대학별로 묶어 보여 준다", async () => {
    respond({
      "admission/university-search": {
        items: [
          { university_name: "서울대학교", department_name: "경영학과" },
          { university_name: "서울대학교", department_name: "의예과" },
        ],
      },
    });
    render(
      <UniversitySelect
        target="upper"
        value={{ university: "", department: "" }}
        onChange={vi.fn()}
      />,
      { wrapper: QueryTestProvider },
    );
    const input = screen.getByRole("combobox", { name: "상한 목표 대학교" });
    fireEvent.change(input, { target: { value: "서울" } });
    expect(mocks.get).not.toHaveBeenCalled();
    expect(await screen.findByText("서울대학교")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("admission/university-search", {
      searchParams: { term: "서울" },
      signal: expect.any(AbortSignal),
    });
  });

  it("선택된 대학의 학과 목록을 정확 일치로 읽어 채운다", async () => {
    respond({
      "admission/university-departments": { items: ["경영학과", "의예과"] },
    });
    render(
      <UniversitySelect
        target="lower"
        value={{ university: "서울대학교", department: "" }}
        onChange={vi.fn()}
      />,
      { wrapper: QueryTestProvider },
    );
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "admission/university-departments",
        {
          searchParams: { name: "서울대학교" },
          signal: expect.any(AbortSignal),
        },
      ),
    );
    expect(await screen.findByText("경영학과")).toBeInTheDocument();
  });
});

describe("UniversitySelect 입력창 동기화", () => {
  it("외부에서 선택된 대학이 바뀌면 입력창 글자도 그 대학으로 맞춘다", () => {
    const { rerender } = render(
      <UniversitySelect
        target="upper"
        value={{ university: "서울대학교", department: "" }}
        onChange={vi.fn()}
      />,
      { wrapper: QueryTestProvider },
    );
    const input = screen.getByRole("combobox", { name: "상한 목표 대학교" });
    expect(input).toHaveValue("서울대학교");
    fireEvent.change(input, { target: { value: "연세" } });
    expect(input).toHaveValue("연세");

    rerender(
      <UniversitySelect
        target="upper"
        value={{ university: "고려대학교", department: "" }}
        onChange={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("combobox", { name: "상한 목표 대학교" }),
    ).toHaveValue("고려대학교");
  });

  it("입력을 지우면 디바운스 검색어도 비워져 검색을 멈춘다", async () => {
    respond({
      "admission/university-search": {
        items: [{ university_name: "서울대학교", department_name: "경영학과" }],
      },
    });
    render(
      <UniversitySelect
        target="upper"
        value={{ university: "", department: "" }}
        onChange={vi.fn()}
      />,
      { wrapper: QueryTestProvider },
    );
    const input = screen.getByRole("combobox", { name: "상한 목표 대학교" });
    fireEvent.change(input, { target: { value: "서울" } });
    expect(await screen.findByText("서울대학교")).toBeInTheDocument();
    mocks.get.mockClear();

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.change(input, { target: { value: "서울" } });
    // 비웠다가 다시 입력하면 이전 검색어가 남아 있지 않고 디바운스를 다시 기다린다.
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
