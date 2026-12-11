import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import VersionUpdateGate from "@/components/VersionUpdateGate";
import type { VersionChecker } from "@/lib/version/versionChecker";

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

const banner = () => screen.queryByText(/새 버전이 있어요/);

test("갱신이 없으면 배너 없이 SPA 로 이동한다", async () => {
  const { go } = setup({ pendingId: null });
  await go("/next");
  expect(screen.getByText("/next")).toBeTruthy();
  expect(banner()).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test("배너는 role=status 안에 두 버튼과 함께 뜨고 포커스를 옮기지 않는다", async () => {
  const { detect } = setup({ pendingId: null });
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("");

  await detect("new");

  expect(status.textContent).toContain(
    "새 버전이 있어요. 새로고침하면 최신 화면으로 바뀌어요.",
  );
  expect(screen.getByRole("button", { name: "지금 새로고침" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "나중에" })).toBeTruthy();
  expect(document.activeElement).toBe(document.body);
});

test("입력이 있는 화면의 배너는 작성 중인 내용이 사라진다고 알린다", () => {
  setup({ start: "/checkout" });
  expect(screen.getByRole("status").textContent).toContain(
    "작성 중인 내용은 사라져요.",
  );
});

test("안전한 화면의 배너에는 내용이 사라진다는 안내가 없다", () => {
  setup({ start: "/" });
  expect(banner()).toBeTruthy();
  expect(screen.getByRole("status").textContent).not.toContain(
    "작성 중인 내용은 사라져요.",
  );
});

test("지금 새로고침은 바로 새로고침한다", () => {
  setup();
  fireEvent.click(screen.getByRole("button", { name: "지금 새로고침" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

test("나중에는 다음 새 id 가 감지될 때까지 배너를 숨긴다", async () => {
  const { detect } = setup();
  fireEvent.click(screen.getByRole("button", { name: "나중에" }));
  expect(banner()).toBeNull();
  await detect("new");
  expect(banner()).toBeNull();
  await detect("newer");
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

test("mutation 이 진행 중이면 SPA 이동을 유지하고 배너를 남긴다", async () => {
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

test("새로고침 뒤에도 옛 id 면 다시 새로고침하지 않고 배너를 보인다", async () => {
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

test("sessionStorage 를 못 쓰면 자동 새로고침 없이 배너만 보인다", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  const { go } = setup();
  await go("/next");
  expect(reload).not.toHaveBeenCalled();
  expect(banner()).toBeTruthy();
});
