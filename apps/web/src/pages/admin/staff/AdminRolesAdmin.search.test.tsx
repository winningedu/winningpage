// AdminRolesAdmin 검색과 쪽 나눔. 거르고 나누는 일은 서버가 하고, 화면은 q 와 page 를 보낸다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

import { renderRoles } from "@/pages/admin/staff/testHelpers";

const role = (n: number) => ({
  id: `r${n}`,
  name: `묶음${n}`,
  description: null,
  is_super: false,
  is_system: false,
  permissions: [],
});
let server: ReturnType<typeof role>[] = [];
// 응답을 붙들어 두면 이전 쪽이 남아 있는지 볼 수 있다.
let hold: Promise<void> | null = null;
let broken = false;
const sent = () => http.get.mock.calls.map((call) => call[1].searchParams);
const params = (search: string) => new URLSearchParams(search);
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText("권한 묶음 검색"), {
    target: { value },
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  server = Array.from({ length: 21 }, (_, i) => role(i + 1));
  hold = null;
  broken = false;
  http.get.mockImplementation((_path, options) => ({
    json: async (schema: { parse: (value: unknown) => unknown }) => {
      const { page, q = "" } = options.searchParams;
      await hold;
      if (broken) throw new Error("서버 오류");
      const found = server.filter((r) => r.name.includes(q));
      return schema.parse({
        items: found.slice((page - 1) * 20, page * 20),
        total: found.length,
        resources: [],
      });
    },
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test("동작 없는 검색 버튼은 없다", async () => {
  renderRoles();
  await screen.findByText("묶음1");

  expect(
    screen.queryByRole("button", { name: "검색" }),
  ).not.toBeInTheDocument();
});

test("쪽 번호는 주소에 두고 그 쪽을 받으며 번호는 앞 쪽에서 이어진다", async () => {
  const { router } = renderRoles();
  await screen.findByText("묶음1");
  expect(screen.queryByText("묶음21")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "2페이지" }));

  const row = (await screen.findByText("묶음21")).closest("tr") as HTMLElement;
  expect(within(row).getByText("21")).toBeInTheDocument();
  expect(params(router.state.location.search).get("page")).toBe("2");
  expect(sent()).toEqual([{ page: 1 }, { page: 2 }]);
});

test("새 쪽을 기다리는 동안 이전 쪽을 흐리게 남기고 번호를 바꾸지 않는다", async () => {
  renderRoles();
  await screen.findByText("묶음1");
  hold = new Promise(() => {});

  fireEvent.click(screen.getByRole("button", { name: "2페이지" }));

  const row = screen.getByText("묶음1").closest("tr") as HTMLElement;
  expect(within(row).getByText("1")).toBeInTheDocument();
  expect(row.closest(".opacity-50")).not.toBeNull();
});

test("검색어는 멈춘 뒤 마지막 값만 보내고 쪽을 지운다", async () => {
  const { router } = renderRoles("/admin/adminRoles?page=2");
  await screen.findByText("묶음21");

  type("묶음");
  type("묶음3");

  await waitFor(() => expect(screen.queryByText("묶음21")).toBeNull());
  expect(screen.getByText("묶음3")).toBeInTheDocument();
  expect(sent()).toEqual([{ page: 2 }, { page: 1, q: "묶음3" }]);
  expect(router.state.location.search).toBe(
    `?q=${encodeURIComponent("묶음3")}`,
  );

  type("");
  expect(router.state.location.search).toBe("");
});

test("주소의 q 로 열면 바로 그 검색어를 보낸다", async () => {
  renderRoles("/admin/adminRoles?q=ㅁㅇ");

  await waitFor(() => expect(sent()).toEqual([{ page: 1, q: "ㅁㅇ" }]));
  expect(screen.getByLabelText("권한 묶음 검색")).toHaveValue("ㅁㅇ");
});

test("없는 쪽으로 열면 1쪽으로 옮긴다", async () => {
  const { router } = renderRoles("/admin/adminRoles?page=9");

  expect(await screen.findByText("묶음1")).toBeInTheDocument();
  expect(router.state.location.search).toBe("");
});

test("마지막 쪽의 마지막 행을 지우면 1쪽이 보인다", async () => {
  http.delete.mockImplementation(async () => {
    server.pop();
  });
  const { router } = renderRoles("/admin/adminRoles?page=2");
  await screen.findByText("묶음21");

  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.change(within(dialog).getByRole("textbox"), {
    target: { value: "정리" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "삭제" }));

  expect(await screen.findByText("묶음1")).toBeInTheDocument();
  expect(router.state.location.search).toBe("");
});

const FAILED = "목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";

test("조회가 실패하면 빈 목록 대신 오류와 다시 시도를 보인다", async () => {
  broken = true;
  renderRoles();

  expect(await screen.findByText(FAILED)).toBeInTheDocument();
  expect(screen.queryByText("권한 묶음이 없습니다.")).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

  expect(await screen.findByText("묶음1")).toBeInTheDocument();
  expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
});

test("같은 목록을 다시 읽다 실패하면 받은 행을 그대로 보인다", async () => {
  renderRoles();
  await screen.findByText("묶음1");
  broken = true;

  fireEvent.click(screen.getByRole("button", { name: "초기화" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  await waitFor(() => expect(console.error).toHaveBeenCalled());

  expect(screen.getByText("묶음1")).toBeInTheDocument();
  expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
});
