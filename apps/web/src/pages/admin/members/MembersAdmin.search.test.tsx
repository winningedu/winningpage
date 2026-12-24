// MembersAdmin 검색. 검색과 쪽은 서버가 나누고, 동작 없는 검색 버튼은 두지 않는다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

vi.mock("@/pages/admin/shared/AdminEngine", () => ({
  AdminTable: ({ rows }: { rows: { id: string; name: string }[] }) => (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>{row.name}</li>
      ))}
    </ul>
  ),
}));

import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  routeApi(http.get, {
    // 9쪽은 끝을 넘은 쪽이다.
    "admin/members": ({ searchParams }: ListRequest) => ({
      items: searchParams.page === "9" ? [] : found(searchParams.q),
      total: 45,
    }),
  });
});

type ListRequest = { searchParams: Record<string, string> };
const found = (q = "") =>
  ["김학생", "이학생"]
    .filter((name) => name.includes(q))
    .map((name) => ({ id: name, name, tenant_name: "" }));
const lastRequest = () => http.get.mock.lastCall?.[1]?.searchParams;

afterEach(() => {
  vi.restoreAllMocks();
});

test("동작 없는 검색 버튼은 없다", async () => {
  renderMembers();
  await screen.findByText("김학생");

  expect(
    screen.queryByRole("button", { name: "검색" }),
  ).not.toBeInTheDocument();
});

test("입력이 멈추면 검색어를 서버에 보내고 받은 행을 보인다", async () => {
  renderMembers();
  await screen.findByText("김학생");
  // 소속 이름을 볼 수 있는 응답이면 안내 문구에도 적는다.
  expect(screen.getByLabelText("회원 검색")).toHaveAttribute(
    "placeholder",
    "소속, 검색",
  );

  fireEvent.change(screen.getByLabelText("회원 검색"), {
    target: { value: "이학생" },
  });

  await waitFor(() => expect(screen.queryByText("김학생")).toBeNull());
  expect(screen.getByText("이학생")).toBeInTheDocument();
  expect(lastRequest()).toEqual({ page: "1", q: "이학생" });
});

test("가입유형을 바꾸면 1쪽으로 가고 서버에 보낸다", async () => {
  const { router } = renderMembers("/admin/members?page=2");
  await screen.findByText("김학생");
  expect(lastRequest()).toEqual({ page: "2" });

  fireEvent.change(screen.getByLabelText("회원구분"), {
    target: { value: "student" },
  });

  await waitFor(() =>
    expect(lastRequest()).toEqual({ page: "1", type: "student" }),
  );
  expect(router.state.location.search).toBe("?type=student");
});

test("끝을 넘은 쪽은 1쪽으로 보낸다", async () => {
  const { router } = renderMembers("/admin/members?page=9");

  await screen.findByText("김학생");
  expect(router.state.location.search).toBe("");
});
