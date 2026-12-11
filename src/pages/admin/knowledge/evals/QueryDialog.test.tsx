import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () =>
    (await import("@/pages/admin/knowledge/evals/fakeApi")).clientMock,
);

import { callsTo, on, resetApi } from "@/pages/admin/knowledge/evals/fakeApi";
import QueryDialog from "@/pages/admin/knowledge/evals/QueryDialog";
import {
  goldenRow,
  renderInRouter,
} from "@/pages/admin/knowledge/evals/testKit";

const target = {
  ...goldenRow,
  career: null,
  selected_topic: null,
  expected_resource_ids: ["r1"],
};

const onClose = vi.fn();
const onSaved = vi.fn();

function renderDialog() {
  return renderInRouter(
    <QueryDialog
      knowledgeType="topic_pattern"
      target={target}
      titles={{ titles: {}, status: "ready" }}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
}

function pressEscape() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "Escape",
  });
}

async function startSaving() {
  let finishSave: (value: unknown) => void = () => {};
  on(
    "PATCH",
    "admin/knowledge-eval/queries/q1",
    () =>
      new Promise((resolve) => {
        finishSave = resolve;
      }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));
  return (value: unknown) => finishSave(value);
}

beforeEach(() => {
  vi.resetAllMocks();
  resetApi();
});

describe("QueryDialog", () => {
  test("바깥을 눌러도 닫히지 않고 입력이 남는다", async () => {
    renderDialog();
    fireEvent.change(await screen.findByPlaceholderText("고2"), {
      target: { value: "고1" },
    });

    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.pointerUp(document.body);
    fireEvent.mouseUp(document.body);
    fireEvent.click(document.body);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByPlaceholderText("고2") as HTMLInputElement).value).toBe(
      "고1",
    );
  });

  test("저장 중에는 Esc 와 취소로 닫히지 않는다", async () => {
    renderDialog();
    const finishSave = await startSaving();
    await vi.waitFor(() =>
      expect(callsTo("PATCH", "admin/knowledge-eval/queries/q1")).toHaveLength(
        1,
      ),
    );

    // react-query 의 isPending 은 한 틱 늦게 반영되므로 닫기 막힘이 걸린 뒤에 누른다.
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "취소" })).toBeDisabled(),
    );
    pressEscape();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();

    finishSave(target);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  test("저장 중이 아니면 Esc 로 닫힌다", async () => {
    renderDialog();
    await screen.findByPlaceholderText("고2");

    pressEscape();

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("QueryDialog 긴 제목과 높이", () => {
  const LONG = "t".repeat(200);

  test("저장 전 검사 문구 alert 가 break-words 로 줄바꿈된다", async () => {
    renderDialog();
    fireEvent.change(await screen.findByPlaceholderText("고2"), {
      target: { value: "" },
    });

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect((await screen.findByRole("alert")).className).toContain(
      "break-words",
    );
  });

  test("기대 자료와 검색 결과의 긴 제목이 min-w-0 break-words 로 줄바꿈된다", async () => {
    on("GET", "admin/knowledge-items/titles", {
      items: [{ id: "r2", title: `s${LONG}` }],
    });
    renderInRouter(
      <QueryDialog
        knowledgeType="topic_pattern"
        target={target}
        titles={{ titles: { r1: `e${LONG}` }, status: "ready" }}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    const expected = await screen.findByText(`e${LONG}`);
    expect(expected.className).toContain("break-words");
    expect(expected.closest("li > div")?.className).toContain("min-w-0");
    fireEvent.change(screen.getByPlaceholderText("자료 제목 검색"), {
      target: { value: "t" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    const found = await screen.findByText(`s${LONG}`);
    expect(found.className).toContain("min-w-0");
    expect(found.className).toContain("break-words");
  });

  test("본문은 max-h-[50vh] 스크롤 칸에 있고 제목과 저장 버튼은 그 밖에 있다", async () => {
    renderDialog();

    const dialog = await screen.findByRole("dialog");
    const body = dialog.querySelector('[class~="max-h-[50vh]"]');
    expect(body?.className).toContain("overflow-y-auto");
    expect(body?.contains(screen.getByPlaceholderText("고2"))).toBe(true);
    expect(body?.contains(screen.getByText("질의 편집"))).toBe(false);
    expect(body?.contains(screen.getByRole("button", { name: "저장" }))).toBe(
      false,
    );
  });
});

describe("QueryDialog 기대 자료 제목", () => {
  function renderWith(
    titles: Record<string, string>,
    status: "loading" | "error" | "ready",
  ) {
    return renderInRouter(
      <QueryDialog
        knowledgeType="topic_pattern"
        target={target}
        titles={{ titles, status }}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );
  }

  test("없는 자료는 uuid 대신 찾을 수 없는 자료로 보이고 id 는 보조로 붙는다", async () => {
    renderWith({}, "ready");
    expect(await screen.findByText("찾을 수 없는 자료")).toBeInTheDocument();
    expect(screen.getByText("r1").className).toContain("text-xs");
  });

  test("제목이 빈 자료는 제목 없는 자료로 보인다", async () => {
    renderWith({ r1: "" }, "ready");
    expect(await screen.findByText("제목 없는 자료")).toBeInTheDocument();
  });

  test("제목을 불러오는 중에는 찾을 수 없다고 하지 않는다", async () => {
    renderWith({}, "loading");
    await screen.findByRole("dialog");
    expect(screen.queryByText("찾을 수 없는 자료")).not.toBeInTheDocument();
    expect(screen.queryByText("r1")).not.toBeInTheDocument();
  });

  test("제목을 불러오지 못하면 한 줄로 알린다", async () => {
    renderWith({}, "error");
    expect(
      await screen.findByText("자료 제목을 불러오지 못했어요"),
    ).toBeInTheDocument();
    expect(screen.queryByText("찾을 수 없는 자료")).not.toBeInTheDocument();
  });

  test("제목을 불러오기 전에 열어도 불러온 뒤에는 제목이 보인다", async () => {
    let load: () => void = () => {};
    function Harness() {
      const [ready, setReady] = useState(false);
      load = () => setReady(true);
      return (
        <QueryDialog
          knowledgeType="topic_pattern"
          target={target}
          titles={
            ready
              ? { titles: { r1: "자료 1" }, status: "ready" }
              : { titles: {}, status: "loading" }
          }
          onClose={onClose}
          onSaved={onSaved}
        />
      );
    }
    renderInRouter(<Harness />);
    await screen.findByRole("dialog");
    act(() => load());
    expect(await screen.findByText("자료 1")).toBeInTheDocument();
  });
});
