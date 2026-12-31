// 칼럼 가져오기 창: 후보를 고르고 하나씩 가져온다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

vi.mock("@/lib/http/client", async () => {
  const { clientMock } = await import("@/pages/admin/shared/fakeApi");
  return clientMock;
});

vi.mock("@/config/site", () => ({
  site: { columnSourceUrl: "https://source.test" },
}));

import ColumnImportButton from "@/pages/admin/column-import/ColumnImportButton";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";

const PATH = "admin/column-import";
const column = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `칼럼 ${n}`,
  category: "입시",
  created_at: `2026-12-0${n}T03:00:00+00:00`,
});

const onRunEnd = vi.fn();
const click = (element: Element) => fireEvent.click(element);

function openDialog() {
  // 확인창은 AdminLayout 처럼 가져오기 창 바깥에 둔다.
  render(<ConfirmAdminHost />);
  const view = render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ColumnImportButton onRunEnd={onRunEnd} />
    </QueryClientProvider>,
  );
  click(screen.getByRole("button", { name: "위닝에듀 칼럼 가져오기" }));
  return view;
}

const checkbox = (name: RegExp | string) =>
  screen.getByRole("checkbox", { name });
const submit = () =>
  screen.getByRole("button", { name: "임시저장으로 가져오기" });
const publishNow = () =>
  screen.getByRole("button", { name: "확인 없이 바로 공개" });
/** 확인창 밖 누름까지 흉내 내려고 누름 전 과정을 보낸다. */
const press = (element: Element) => {
  fireEvent.pointerDown(element);
  fireEvent.mouseDown(element);
  fireEvent.pointerUp(element);
  fireEvent.mouseUp(element);
  fireEvent.click(element);
};

beforeEach(() => {
  resetApi();
  onRunEnd.mockReset();
  on("GET", PATH, { items: [column(2), column(1)] });
});

afterEach(cleanup);

describe("칼럼 가져오기 창의 목록", () => {
  it("가져온 칼럼이 임시저장이 된다고 알린다", async () => {
    openDialog();

    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "임시저장으로 가져온 칼럼은 공개로 바꾸기 전까지 사이트에 보이지 않습니다.",
    );
  });

  it("제목, 분류, 날짜를 보이고 처음에는 아무것도 고르지 않는다", async () => {
    openDialog();

    expect(await screen.findByText("칼럼 2")).toBeInTheDocument();
    expect(
      screen.getByText(formatDateTimeDotted(column(2).created_at), {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("입시", { exact: false })).toHaveLength(2);
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box).not.toBeChecked();
    }
    expect(submit()).toBeDisabled();
  });

  it("전체 선택으로 모두 고르고 푼다", async () => {
    openDialog();
    await screen.findByText("칼럼 2");

    click(checkbox("전체 선택"));
    expect(checkbox(/칼럼 1/)).toBeChecked();
    expect(checkbox(/칼럼 2/)).toBeChecked();

    click(checkbox("전체 선택"));
    expect(checkbox(/칼럼 1/)).not.toBeChecked();
    expect(submit()).toBeDisabled();
  });

  it("불러오는 동안 알린다", async () => {
    on("GET", PATH, () => new Promise(() => {}));
    openDialog();

    expect(screen.getByText("칼럼을 불러오는 중입니다.")).toBeInTheDocument();
  });

  it("불러오지 못하면 서버의 이유와 다시 시도를 보인다", async () => {
    on("GET", PATH, () => {
      throw new FakeApiError(503, "X", "원본을 읽지 못했습니다.");
    });
    openDialog();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "원본을 읽지 못했습니다.",
    );

    on("GET", PATH, { items: [column(1)] });
    click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("칼럼 1")).toBeInTheDocument();
  });

  it("가져올 것이 없으면 알린다", async () => {
    on("GET", PATH, { items: [] });
    openDialog();

    expect(
      await screen.findByText("가져올 칼럼이 없습니다."),
    ).toBeInTheDocument();
  });
});

/** POST 마다 테스트가 끝낼 때까지 기다리는 응답을 만든다. */
function holdPosts() {
  const pending: ((reason?: Error) => void)[] = [];
  on("POST", PATH, ({ json }: { json: { id: string } }) => {
    return new Promise((resolve, reject) => {
      pending.push((reason) =>
        reason ? reject(reason) : resolve({ id: json.id, title: "새 글" }),
      );
    });
  });
  return pending;
}

const sentIds = () =>
  callsTo("POST", PATH).map((call) => (call.options.json as { id: string }).id);

async function selectAllAndSubmit() {
  const view = openDialog();
  await screen.findByText("칼럼 2");
  click(checkbox("전체 선택"));
  click(submit());
  return view;
}

describe("칼럼 가져오기 실행", () => {
  it("하나씩 차례로 보내고 진행을 보이며 끝나면 목록을 다시 받게 한다", async () => {
    const pending = holdPosts();
    await selectAllAndSubmit();

    expect(await screen.findByText("1 / 2")).toBeInTheDocument();
    expect(sentIds()).toEqual([column(2).id]);
    expect(onRunEnd).not.toHaveBeenCalled();

    pending[0]?.();
    expect(await screen.findByText("2 / 2")).toBeInTheDocument();
    expect(sentIds()).toEqual([column(2).id, column(1).id]);

    pending[1]?.();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "2건을 임시저장으로 가져왔습니다. 목록에서 확인한 뒤 공개로 바꿔 주세요.",
    );
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("칼럼 2")).toBeNull();
    expect(screen.getByText("가져올 칼럼이 없습니다.")).toBeInTheDocument();
  });

  it("가져오는 동안에는 다시 누르거나 고르거나 닫을 수 없다", async () => {
    const pending = holdPosts();
    await selectAllAndSubmit();
    await screen.findByText("1 / 2");

    expect(submit()).toBeDisabled();
    expect(checkbox(/칼럼 1/)).toBeDisabled();
    expect(checkbox("전체 선택")).toBeDisabled();
    expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    click(submit());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(sentIds()).toHaveLength(1);

    pending[0]?.();
    await screen.findByText("2 / 2");
    pending[1]?.();
    await screen.findByRole("status");
    click(screen.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("하나가 실패해도 나머지를 가져오고, 실패한 것은 이유와 함께 남는다", async () => {
    const pending = holdPosts();
    await selectAllAndSubmit();
    await screen.findByText("1 / 2");

    pending[0]?.(
      new FakeApiError(409, "X", "같은 제목의 칼럼이 이미 있습니다."),
    );
    await screen.findByText("2 / 2");
    pending[1]?.();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "1건을 임시저장으로 가져왔습니다. 목록에서 확인한 뒤 공개로 바꿔 주세요. 1건은 가져오지 못했습니다.",
    );
    expect(checkbox(/칼럼 2/)).toHaveAccessibleName(
      /같은 제목의 칼럼이 이미 있습니다/,
    );
    expect(screen.queryByText("칼럼 1")).toBeNull();
    expect(onRunEnd).toHaveBeenCalledTimes(1);
  });

  it("모두 실패해도 서버에 들어갔을 수 있어 목록을 다시 받게 한다", async () => {
    on("POST", PATH, () => {
      throw new FakeApiError(503, "X", "원본을 읽지 못했습니다.");
    });
    await selectAllAndSubmit();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "0건을 임시저장으로 가져왔습니다. 목록에서 확인한 뒤 공개로 바꿔 주세요. 2건은 가져오지 못했습니다.",
    );
    expect(onRunEnd).toHaveBeenCalledTimes(1);
  });

  it("화면을 벗어나 창이 사라지면 다음 칼럼을 보내지 않는다", async () => {
    const pending = holdPosts();
    const view = await selectAllAndSubmit();
    await screen.findByText("1 / 2");

    view.unmount();
    pending[0]?.();
    // 남은 요청이 있었다면 보냈을 만큼 비동기 작업을 흘려보낸다.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(sentIds()).toEqual([column(2).id]);
  });

  it("검증에 걸리면 서버가 적은 사유를 보인다", async () => {
    on("POST", PATH, () => {
      throw Object.assign(
        new FakeApiError(
          400,
          "VALIDATION_FAILED",
          "요청 값이 올바르지 않아요.",
        ),
        { problem: { errors: [{ path: "values", message: "3MB 이하" }] } },
      );
    });
    await selectAllAndSubmit();

    await screen.findByRole("status");
    expect(checkbox(/칼럼 2/)).toHaveAccessibleName(/3MB 이하/);
  });
});

const sentBodies = () => callsTo("POST", PATH).map((call) => call.options.json);

async function selectAllAndAskPublish() {
  const view = openDialog();
  await screen.findByText("칼럼 2");
  click(checkbox("전체 선택"));
  click(publishNow());
  await screen.findByRole("alertdialog");
  return view;
}

const importDialog = () =>
  screen.queryByRole("dialog", {
    name: "위닝에듀 칼럼 가져오기",
    hidden: true,
  });

describe("확인 없이 바로 공개", () => {
  beforeEach(() => {
    on("POST", PATH, { id: "new", title: "새 글" });
  });

  it("임시저장 버튼은 publish 를 끄고 보낸다", async () => {
    await selectAllAndSubmit();
    await screen.findByRole("status");

    expect(sentBodies()).toEqual([
      { id: column(2).id, publish: false },
      { id: column(1).id, publish: false },
    ]);
  });

  it("책임을 알리고 묻고, 확인하면 publish 를 켜고 보낸다", async () => {
    await selectAllAndAskPublish();

    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveAccessibleName(
      "선택한 2건을 확인 없이 바로 공개할까요?",
    );
    expect(confirm).toHaveAccessibleDescription(
      "본문에 '위닝에듀' 이름이나 링크가 남아 있어도 그대로 사이트에 보입니다. 확인하지 않고 공개한 글에서 생기는 문제는 공개한 분이 직접 책임지셔야 합니다.",
    );
    expect(sentBodies()).toEqual([]);

    press(screen.getByRole("button", { name: "바로 공개" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "2건을 바로 공개했습니다.",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("임시저장");
    expect(sentBodies()).toEqual([
      { id: column(2).id, publish: true },
      { id: column(1).id, publish: true },
    ]);
    expect(importDialog()).toBeInTheDocument();
  });

  it("취소하면 아무것도 보내지 않고 창과 선택을 둔다", async () => {
    await selectAllAndAskPublish();

    press(screen.getByRole("button", { name: "취소" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(importDialog()).toBeInTheDocument();
    expect(checkbox(/칼럼 1/)).toBeChecked();
    expect(checkbox(/칼럼 2/)).toBeChecked();
    expect(sentBodies()).toEqual([]);
  });

  it("확인창에서 Esc 를 눌러도 가져오기 창은 남는다", async () => {
    await selectAllAndAskPublish();

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(importDialog()).toBeInTheDocument();
    expect(sentBodies()).toEqual([]);
  });

  it("묻는 사이에 가져오기 창이 사라지면 확인해도 보내지 않는다", async () => {
    const view = await selectAllAndAskPublish();

    view.unmount();
    click(screen.getByRole("button", { name: "바로 공개" }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(sentBodies()).toEqual([]);
    expect(onRunEnd).not.toHaveBeenCalled();
  });
});
