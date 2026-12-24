// 여러 항목을 고르는 선택란(multiSelect)의 입력, 서버 검색, 이름 조회, 목록 셀 검증.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  AdminForm,
  AdminMultiSelect,
  AdminTable,
} from "@/pages/admin/shared/AdminEngine";

type Query = { q: string } | { ids: string[] };

const options = [
  { value: "t-bon", label: "본사" },
  { value: "t-busan", label: "위닝부산캠퍼스" },
  { value: "t-jo", label: "조달청" },
];

// 서버 흉내. q 는 이름에 그 글자가 든 것, ids 는 그 id 만 준다.
function answer(query: Query) {
  return options.filter((option) =>
    "q" in query
      ? option.label.includes(query.q)
      : query.ids.includes(option.value),
  );
}

function server() {
  return vi.fn(async (query: Query, _signal?: AbortSignal) => answer(query));
}

function later() {
  let resolve: (value: typeof options) => void = () => {};
  const promise = new Promise<typeof options>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fieldWith(searchOptions: unknown) {
  return {
    key: "tenant_ids",
    label: "노출 대상",
    type: "multiSelect",
    emptyLabel: "공통",
    searchOptions,
  };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderForm(
  tenantIds: string[] | null,
  {
    searchOptions = server(),
    config = {},
    fieldOverrides = {},
    extraFields = [],
  }: {
    searchOptions?: ReturnType<typeof server>;
    config?: Record<string, unknown>;
    fieldOverrides?: Record<string, unknown>;
    extraFields?: Record<string, unknown>[];
  } = {},
) {
  const onSave = vi.fn();
  render(
    <AdminForm
      config={
        {
          title: "테스트",
          table: "t",
          order: "id",
          columns: [],
          fields: [
            ...extraFields,
            { ...fieldWith(searchOptions), ...fieldOverrides },
          ],
          ...config,
        } as never
      }
      mode="edit"
      row={{ id: "r1", tenant_ids: tenantIds } as never}
      onCancel={() => {}}
      onSave={onSave}
      onUpload={(async () => null) as never}
      onRemoveFiles={() => {}}
    />,
    { wrapper },
  );
  return { onSave, searchOptions };
}

function input() {
  return screen.getByRole("combobox", { name: "노출 대상" });
}

// inputType 이 없는 change 는 Base UI 가 자동 완성으로 보고 목록을 열지 않는다.
function search(keyword: string) {
  fireEvent.input(input(), {
    target: { value: keyword },
    inputType: "insertText",
  });
}

async function pick(name: string) {
  search(name);
  fireEvent.click(await screen.findByRole("option", { name }));
}

function optionNames() {
  return screen.queryAllByRole("option").map((option) => option.textContent);
}

function removeButton(name: string) {
  return screen.queryByRole("button", { name: `${name} 삭제` });
}

function findRemoveButton(name: string) {
  return screen.findByRole("button", { name: `${name} 삭제` });
}

function queries(searchOptions: ReturnType<typeof server>) {
  return searchOptions.mock.calls.map(([query]) => query);
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminForm multiSelect", () => {
  test("두 곳을 고르면 값이 id 배열이 되고 이름표를 지우면 배열에서 빠진다", async () => {
    const { onSave } = renderForm(null);

    await pick("조달청");
    await pick("본사");

    expect(removeButton("조달청")).toBeInTheDocument();
    expect(removeButton("본사")).toBeInTheDocument();
    save();
    expect(onSave.mock.calls[0]?.[0].tenant_ids).toEqual(["t-jo", "t-bon"]);

    fireEvent.click(removeButton("조달청") as HTMLElement);

    expect(removeButton("조달청")).not.toBeInTheDocument();
  });

  test("이름표를 지우고 저장하면 그 id 가 빠진 배열이 나간다", async () => {
    const { onSave } = renderForm(["t-jo", "t-bon"]);

    fireEvent.click(await findRemoveButton("조달청"));
    save();

    expect(onSave.mock.calls[0]?.[0].tenant_ids).toEqual(["t-bon"]);
  });

  test("아무것도 고르지 않으면 emptyLabel 이 보인다", async () => {
    renderForm(null);

    expect(input()).toHaveAttribute("placeholder", "공통");

    await pick("본사");

    expect(input()).not.toHaveAttribute("placeholder", "공통");
  });

  test("치지 않고 열면 빈 검색어로 물어 전체를 보여 준다", async () => {
    const { searchOptions } = renderForm(null);

    fireEvent.mouseDown(input());
    fireEvent.click(input());

    await waitFor(() =>
      expect(optionNames()).toEqual(["본사", "위닝부산캠퍼스", "조달청"]),
    );
    expect(queries(searchOptions)).toEqual([{ q: "" }]);
  });

  test("빠르게 이어 치면 멈춘 뒤 마지막 글자로 한 번만 묻는다", async () => {
    const { searchOptions } = renderForm(null);

    search("위");
    search("위닝");
    search("위닝부");

    expect(searchOptions).not.toHaveBeenCalled();
    await waitFor(() => expect(optionNames()).toEqual(["위닝부산캠퍼스"]));
    expect(queries(searchOptions)).toEqual([{ q: "위닝부" }]);
  });

  test("검색어는 25자까지만 보낸다", async () => {
    const { searchOptions } = renderForm(null);

    search("가".repeat(26));

    await waitFor(() =>
      expect(queries(searchOptions)).toEqual([{ q: "가".repeat(25) }]),
    );
  });

  test("받은 선택지는 친 글자와 달라도 거르지 않고 보여 준다", async () => {
    const searchOptions = server().mockResolvedValue([
      { value: "t-jo", label: "조달청" },
    ]);
    renderForm(null, { searchOptions });

    search("ㅋㅋㅋ");

    await waitFor(() => expect(optionNames()).toEqual(["조달청"]));
  });

  test("다음 결과를 받는 동안 이전 선택지가 남고 늦게 온 옛 응답이 덮지 않는다", async () => {
    const old = later();
    const next = later();
    const searchOptions = server().mockImplementation((query) => {
      if ("q" in query && query.q === "본") return old.promise;
      if ("q" in query && query.q === "부산") return next.promise;
      return Promise.resolve(answer(query));
    });
    renderForm(null, { searchOptions });

    search("조");
    await waitFor(() => expect(optionNames()).toEqual(["조달청"]));
    search("본");
    await waitFor(() =>
      expect(queries(searchOptions)).toContainEqual({ q: "본" }),
    );
    expect(optionNames()).toEqual(["조달청"]);
    search("부산");
    await waitFor(() =>
      expect(queries(searchOptions)).toContainEqual({ q: "부산" }),
    );
    next.resolve(answer({ q: "부산" }));
    await waitFor(() => expect(optionNames()).toEqual(["위닝부산캠퍼스"]));
    old.resolve(answer({ q: "본" }));
    await act(() => new Promise((done) => setTimeout(done, 10)));

    expect(optionNames()).toEqual(["위닝부산캠퍼스"]);
  });

  test("저장된 id 의 이름은 ids 로 묻고 받기 전에는 id 를 보이지 않는다", async () => {
    const { searchOptions } = renderForm(["t-jo", "t-bon"]);

    expect(screen.queryByText("t-jo")).not.toBeInTheDocument();
    expect(await findRemoveButton("조달청")).toBeInTheDocument();
    expect(removeButton("본사")).toBeInTheDocument();
    expect(queries(searchOptions)).toEqual([{ ids: ["t-jo", "t-bon"] }]);
  });

  test("방금 고른 기관은 검색어가 바뀌어도 이름으로 보이고 다시 묻지 않는다", async () => {
    const { searchOptions } = renderForm(null);

    await pick("조달청");
    search("부산");
    await waitFor(() => expect(optionNames()).toEqual(["위닝부산캠퍼스"]));

    // 목록이 열려 있으면 바깥은 접근성 트리에서 빠지므로 글자로 찾는다.
    expect(screen.getByText("조달청")).toBeInTheDocument();
    expect(queries(searchOptions).some((query) => "ids" in query)).toBe(false);
  });

  test.each([
    ["응답에 없는", async () => []],
    [
      "조회가 실패한",
      async () => {
        throw new Error("fail");
      },
    ],
  ])(
    "%s 저장된 id 도 이름표로 남고 대상을 바꾸지 않으면 그대로 저장된다",
    async (_, lookup) => {
      const { onSave } = renderForm(["t-gone", "t-jo"], {
        searchOptions: server().mockImplementation(lookup),
        extraFields: [{ key: "name", label: "이름", type: "text" }],
      });

      expect(await findRemoveButton("t-gone")).toBeInTheDocument();
      fireEvent.change(screen.getAllByRole("textbox")[0] as HTMLElement, {
        target: { value: "새 이름" },
      });
      save();

      expect(onSave.mock.calls[0]?.[0].tenant_ids).toEqual(["t-gone", "t-jo"]);
    },
  );

  test("disabled 에서는 고르거나 지울 수 없다", async () => {
    const onChange = vi.fn();
    render(
      <AdminMultiSelect
        field={fieldWith(server()) as never}
        value={["t-jo"]}
        onChange={onChange}
        disabled
      />,
      { wrapper },
    );

    const remove = await findRemoveButton("조달청");
    fireEvent.click(remove);
    fireEvent.mouseDown(input());
    fireEvent.click(input());

    expect(input()).toBeDisabled();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test.each([
    ["읽기 전용 화면", { config: { readOnly: true } }],
    ["readOnly 필드", { fieldOverrides: { readOnly: true } }],
  ])("%s 에서는 고르거나 지울 수 없고 이름만 보인다", async (_, overrides) => {
    renderForm(["t-jo", "t-bon"], overrides);

    expect(await screen.findByText("조달청, 본사")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(removeButton("조달청")).not.toBeInTheDocument();
  });

  test("읽기 전용에서 비어 있으면 emptyLabel 이 보인다", () => {
    renderForm(null, { config: { readOnly: true } });

    expect(screen.getByText("공통")).toBeInTheDocument();
  });
});

describe("AdminForm multiSelect 입력", () => {
  test("한글을 조합하는 중에도 입력한 글자로 검색한다", async () => {
    const { searchOptions } = renderForm(null);

    fireEvent.compositionStart(input());
    search("조");

    await waitFor(() =>
      expect(queries(searchOptions)).toContainEqual({ q: "조" }),
    );
    expect(input()).toHaveValue("조");
  });

  function pressEnter() {
    // jsdom 은 암묵 제출을 하지 않는다. 브라우저처럼 keydown 을 막지 않았을 때만 제출한다.
    if (fireEvent.keyDown(input(), { key: "Enter" })) {
      act(() => (input() as HTMLInputElement).form?.requestSubmit());
    }
  }

  test("검색란에서 Enter 를 눌러도 폼을 저장하지 않는다", async () => {
    const { onSave } = renderForm(null, {
      extraFields: [{ key: "name", label: "이름", type: "text" }],
    });
    // 바꾼 것이 없는 저장은 폼이 스스로 끝내므로 다른 칸을 먼저 바꾼다.
    fireEvent.change(screen.getAllByRole("textbox")[0] as HTMLElement, {
      target: { value: "새 카드" },
    });

    search("ㅋㅋㅋ");
    pressEnter();

    expect(onSave).not.toHaveBeenCalled();
  });

  test("가리킨 선택지에서 Enter 를 누르면 고르고 저장하지 않는다", async () => {
    const { onSave } = renderForm(null);

    search("조");
    await screen.findByRole("option", { name: "조달청" });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    await waitFor(() =>
      expect(input()).toHaveAttribute("aria-activedescendant"),
    );
    pressEnter();

    expect(await findRemoveButton("조달청")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("AdminForm multiSelect 키", () => {
  test("목록을 닫은 채 Escape 를 눌러도 고른 것이 남는다", async () => {
    renderForm(["t-jo", "t-bon"]);
    await findRemoveButton("조달청");

    fireEvent.keyDown(input(), { key: "Escape" });

    expect(removeButton("조달청")).toBeInTheDocument();
    expect(removeButton("본사")).toBeInTheDocument();
  });

  test("빈 검색란에서 Backspace 를 누르면 마지막 것을 지운다", async () => {
    renderForm(["t-jo", "t-bon"]);
    await findRemoveButton("본사");

    fireEvent.keyDown(input(), { key: "Backspace" });

    expect(removeButton("본사")).not.toBeInTheDocument();
    expect(removeButton("조달청")).toBeInTheDocument();
  });
});

describe("AdminForm multiSelect 빈 목록", () => {
  test("일치하는 것이 없으면 그렇게 알린다", async () => {
    renderForm(null);

    search("ㅋㅋㅋ");

    expect(
      await screen.findByText("일치하는 항목이 없습니다."),
    ).toBeInTheDocument();
  });

  test("받는 중에는 일치 없음 대신 불러오는 중이라고 알린다", async () => {
    const pending = later();
    renderForm(null, {
      searchOptions: server().mockImplementation(() => pending.promise),
    });

    search("조");

    expect(await screen.findByText("불러오는 중입니다.")).toBeInTheDocument();
    expect(
      screen.queryByText("일치하는 항목이 없습니다."),
    ).not.toBeInTheDocument();
    pending.resolve([]);
    expect(
      await screen.findByText("일치하는 항목이 없습니다."),
    ).toBeInTheDocument();
  });

  test("검색이 실패하면 실패했다고 알린다", async () => {
    renderForm(null, {
      searchOptions: server().mockRejectedValue(new Error("fail")),
    });

    search("조");

    expect(
      await screen.findByText("목록을 불러오지 못했습니다."),
    ).toBeInTheDocument();
  });
});

describe("AdminTable multiSelect 열", () => {
  function renderTable(rows: Record<string, unknown>[]) {
    const searchOptions = server();
    render(
      <AdminTable
        config={
          {
            title: "테스트",
            table: "t",
            order: "id",
            columns: [fieldWith(searchOptions)],
          } as never
        }
        rows={rows as never}
        page={1}
        setPage={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
      { wrapper },
    );
    return { table: within(screen.getByRole("table")), searchOptions };
  }

  test("그 쪽의 id 를 한 번에 묻고 이름을 쉼표로 이어 보여 준다", async () => {
    const { table, searchOptions } = renderTable([
      { id: "r1", tenant_ids: ["t-jo", "t-bon", "t-gone"] },
      { id: "r2", tenant_ids: ["t-bon", "t-busan"] },
      { id: "r3", tenant_ids: null },
    ]);

    expect(await table.findByText("조달청, 본사, t-gone")).toBeInTheDocument();
    expect(table.getByText("본사, 위닝부산캠퍼스")).toBeInTheDocument();
    expect(queries(searchOptions)).toEqual([
      { ids: ["t-jo", "t-bon", "t-gone", "t-busan"] },
    ]);
  });

  test.each([null, []])("비어 있으면(%j) emptyLabel 을 보여 준다", (value) => {
    const { table, searchOptions } = renderTable([
      { id: "r1", tenant_ids: value },
    ]);

    expect(table.getByText("공통")).toBeInTheDocument();
    expect(searchOptions).not.toHaveBeenCalled();
  });
});
