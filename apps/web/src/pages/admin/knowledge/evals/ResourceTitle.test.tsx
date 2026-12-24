import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import ResourceTitle, {
  resourceLabel,
} from "@/pages/admin/knowledge/evals/ResourceTitle";

const ID = "3f1c2d4e-0000-4000-8000-000000000001";

describe("resourceLabel", () => {
  test("제목이 있으면 제목만 보인다", () => {
    expect(
      resourceLabel(ID, { titles: { [ID]: "자료 1" }, status: "ready" }),
    ).toEqual({ main: "자료 1", sub: null });
  });

  test("응답에 없는 id 는 찾을 수 없는 자료와 id 로 보인다", () => {
    expect(resourceLabel(ID, { titles: {}, status: "ready" })).toEqual({
      main: "찾을 수 없는 자료",
      sub: ID,
    });
  });

  test("제목이 빈 자료는 제목 없는 자료와 id 로 보인다", () => {
    expect(
      resourceLabel(ID, { titles: { [ID]: "" }, status: "ready" }),
    ).toEqual({ main: "제목 없는 자료", sub: ID });
  });

  test("불러오는 중에는 찾을 수 없다고 하지 않는다", () => {
    expect(resourceLabel(ID, { titles: {}, status: "loading" })).toEqual({
      main: null,
      sub: null,
    });
  });

  test("불러오지 못했으면 id 만 보조로 보인다", () => {
    expect(resourceLabel(ID, { titles: {}, status: "error" })).toEqual({
      main: null,
      sub: ID,
    });
  });
});

describe("ResourceTitle", () => {
  test("id 는 본 라벨이 아니라 작은 보조 글씨로 보인다", () => {
    render(<ResourceTitle id={ID} source={{ titles: {}, status: "ready" }} />);
    expect(screen.getByText("찾을 수 없는 자료")).toBeInTheDocument();
    const sub = screen.getByText(ID);
    expect(sub.className).toContain("text-xs");
    expect(sub.className).toContain("break-all");
  });
});
