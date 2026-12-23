import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import VersionUpdateGate from "@/components/VersionUpdateGate";
import type { VersionChecker } from "@/lib/version/types";

const reload = vi.fn();
const targetMounted = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  reload.mockReset();
  targetMounted.mockReset();
});

function fakeChecker(initialId: string | null = null) {
  let pendingId = initialId;
  const listeners = new Set<() => void>();
  const checker: VersionChecker = {
    start: () => () => {},
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPendingId: () => pendingId,
    getFirstCheckDone: () => true,
  };
  const detect = (id: string) =>
    act(() => {
      pendingId = id;
      for (const listener of listeners) listener();
    });
  return { checker, detect };
}

function Target({ name }: { name: string }) {
  targetMounted(name);
  return <p>{name}</p>;
}

function setup({
  pendingId = "new" as string | null,
  start = "/",
  client = new QueryClient(),
} = {}) {
  const { checker, detect } = fakeChecker(pendingId);
  const router = createMemoryRouter(
    [
      {
        Component: () => (
          <VersionUpdateGate
            checker={checker}
            queryClient={client}
            reload={reload}
          >
            <Outlet />
          </VersionUpdateGate>
        ),
        children: ["/", "/next", "/checkout"].map((path) => ({
          path,
          element: <Target name={path} />,
        })),
      },
    ],
    { initialEntries: [start] },
  );
  const view = render(<RouterProvider router={router} />);
  const go = (to: string) => act(() => router.navigate(to));
  return { detect, go, view, router };
}

const banner = () => screen.queryByRole("alertdialog");

test("갱신이 없으면 안내창 없이 SPA 로 이동한다", async () => {
  const { go } = setup({ pendingId: null });
  await go("/next");
  expect(screen.getByText("/next")).toBeTruthy();
  expect(banner()).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test("새 버전이 감지되면 제목과 설명이 있는 확인 버튼 하나짜리 안내창이 뜬다", async () => {
  const { detect } = setup({ pendingId: null });
  expect(banner()).toBeNull();

  await detect("new");

  const dialog = await screen.findByRole("alertdialog", {
    name: "새 버전이 있어요",
  });
  expect(dialog.textContent).toContain("새로고침하면 최신 화면으로 바뀌어요.");
  expect(within(dialog).getAllByRole("button")).toHaveLength(1);
  expect(within(dialog).getByRole("button", { name: "확인" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "나중에" })).toBeNull();
});

test("안내창은 shadcn 기본 층(z-50)을 그대로 쓴다", async () => {
  setup();
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.className).toContain("z-50");
  expect(dialog.className).not.toContain("z-10000");
  const overlay = document.querySelector("[data-slot=alert-dialog-overlay]");
  expect(overlay?.className).toContain("z-50");
});

test("입력이 있는 화면의 안내창은 작성 중인 내용이 사라진다고 알린다", async () => {
  setup({ start: "/checkout" });
  expect((await screen.findByRole("alertdialog")).textContent).toContain(
    "작성 중인 내용은 사라져요.",
  );
});

test("안전한 화면의 안내창에는 내용이 사라진다는 안내가 없다", async () => {
  setup({ start: "/" });
  expect((await screen.findByRole("alertdialog")).textContent).not.toContain(
    "작성 중인 내용은 사라져요.",
  );
});

test("확인을 누르면 바로 새로고침한다", async () => {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "확인" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

test("Escape 와 바깥 클릭으로는 닫히지 않는다", async () => {
  setup();
  await screen.findByRole("alertdialog");

  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "Escape",
  });
  const overlay = document.querySelector("[data-slot=alert-dialog-overlay]");
  expect(overlay).toBeTruthy();
  fireEvent.pointerDown(overlay as Element);
  fireEvent.click(overlay as Element);

  expect(banner()).toBeTruthy();
});

test("안전하면 다음 이동은 대상 화면을 그리지 않고 문서를 다시 불러온다", async () => {
  const { go, router } = setup();
  expect(reload).not.toHaveBeenCalled();

  await go("/next");

  expect(reload).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe("/next");
  expect(targetMounted).not.toHaveBeenCalledWith("/next");
});

test("같은 화면의 query 변경은 새로고침하지 않는다", async () => {
  const { go } = setup();
  await go("/?tab=2");
  expect(reload).not.toHaveBeenCalled();
});

test("mutation 이 진행 중이면 SPA 이동을 유지하고 안내창을 남긴다", async () => {
  const client = new QueryClient();
  vi.spyOn(client, "isMutating").mockReturnValue(1);
  const { go } = setup({ client });
  await go("/next");
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByText("/next")).toBeTruthy();
  expect(banner()).toBeTruthy();
});

test.each([
  ["/", "/checkout"],
  ["/checkout", "/next"],
])("결제 화면이 낀 이동(%s 에서 %s)은 SPA 로 둔다", async (start, to) => {
  const { go } = setup({ start });
  await go(to);
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByText(to)).toBeTruthy();
  expect(banner()).toBeTruthy();
});

test("새로고침 뒤에도 옛 id 면 다시 새로고침하지 않고 안내창을 보인다", async () => {
  const first = setup();
  await first.go("/next");
  first.view.unmount();
  reload.mockReset();

  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
  const second = setup({ start: "/next" });
  await second.go("/");

  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByText("/")).toBeTruthy();
  expect(banner()).toBeTruthy();
});

test("sessionStorage 를 못 쓰면 자동 새로고침 없이 안내창만 보인다", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  const { go } = setup();
  await go("/next");
  expect(reload).not.toHaveBeenCalled();
  expect(banner()).toBeTruthy();
});
