import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/http/client";
import RecordView from "@/premium/RecordView";

const failure = (status: number, detail = "실패") =>
  new ApiError({ status, code: "ERROR", detail });

function view(data: string | undefined, error: Error | null) {
  render(
    <RecordView data={data} error={error} failMessage="불러오지 못했어요">
      {(value) => <p>{value}</p>}
    </RecordView>,
  );
}

describe("받은 기록 보이기", () => {
  it("받기 전에는 불러오는 중이다", () => {
    view(undefined, null);
    expect(screen.getByText("불러오는 중이에요")).toBeVisible();
  });

  it("받은 것 없이 실패하면 오류 한 줄이다", () => {
    view(undefined, failure(500));
    expect(screen.getByRole("alert")).toHaveTextContent("불러오지 못했어요");
  });

  it.each([403, 404])(
    "%s 는 받은 것을 감추고 서버의 문구를 보인다",
    (status) => {
      view("자료", failure(status, "볼 수 없어요"));
      expect(
        screen.getByRole("heading", { name: "볼 수 없어요" }),
      ).toBeVisible();
      expect(screen.queryByText("자료")).toBeNull();
    },
  );

  it("그 밖의 실패는 받은 것을 그대로 둔다", () => {
    view("자료", failure(500));
    expect(screen.getByText("자료")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
