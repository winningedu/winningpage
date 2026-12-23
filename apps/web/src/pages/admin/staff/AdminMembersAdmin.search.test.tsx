// AdminMembersAdmin 검색. 입력하는 대로 목록이 걸러지고, 동작 없는 검색 버튼은 두지 않는다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen } from "@testing-library/react";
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

import { renderMembers, routeApi } from "@/pages/admin/staff/testHelpers";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  routeApi(http.get, {
    "admin/staff": {
      items: [
        {
          profile_id: "p1",
          status: "active",
          member_name: "김관리",
          member_email: "kim@example.com",
          permissions: [
            { resourceKey: "refundRequests", level: "edit" },
            { resourceKey: "revenue", level: "view" },
          ],
        },
        {
          profile_id: "p2",
          status: "active",
          member_name: "이운영",
          member_email: "lee@example.com",
          permissions: [
            { resourceKey: "refundRequests", level: "view" },
            { resourceKey: "revenue", level: "download" },
          ],
        },
        {
          profile_id: "p3",
          status: "invited",
          member_name: "박초대",
          member_email: "park@example.com",
          permissions: [],
        },
      ],
      roles: [{ id: "role-1", name: "운영자", is_super: false }],
      resources: [
        { key: "refundRequests", group_title: "매출", label: "환불 신청" },
        { key: "revenue", group_title: "매출", label: "매출 현황" },
      ],
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test("목록은 GET admin/staff 로 그린다", async () => {
  renderMembers();

  expect(await screen.findByText("김관리")).toBeInTheDocument();
  expect(http.get).toHaveBeenCalledWith("admin/staff", expect.anything());
});

test("동작 없는 검색 버튼은 없다", async () => {
  renderMembers();
  await screen.findByText("김관리");

  expect(
    screen.queryByRole("button", { name: "검색" }),
  ).not.toBeInTheDocument();
});

test("입력하는 대로 목록이 걸러진다", async () => {
  renderMembers();
  await screen.findByText("김관리");

  fireEvent.change(screen.getByLabelText("관리자 검색"), {
    target: { value: "이운영" },
  });

  expect(screen.getByText("이운영")).toBeInTheDocument();
  expect(screen.queryByText("김관리")).not.toBeInTheDocument();
});

test("주소의 q 로 시작하면 그 검색어로 걸러진 목록을 보인다", async () => {
  renderMembers("/admin/adminMembers?q=이운영");

  expect(await screen.findByText("이운영")).toBeInTheDocument();
  expect(screen.queryByText("김관리")).not.toBeInTheDocument();
  expect(screen.getByLabelText("관리자 검색")).toHaveValue("이운영");
});

test("입력한 검색어는 주소의 q 에 써지고 비우면 지워진다", async () => {
  const { router } = renderMembers();
  await screen.findByText("김관리");

  fireEvent.change(screen.getByLabelText("관리자 검색"), {
    target: { value: "이운영" },
  });
  expect(router.state.location.search).toBe("?q=%EC%9D%B4%EC%9A%B4%EC%98%81");

  fireEvent.change(screen.getByLabelText("관리자 검색"), {
    target: { value: "" },
  });
  expect(router.state.location.search).toBe("");
});

test("직원 목록 표는 이름 있는 스크롤 영역이고 관리 열은 오른쪽에 고정된다", async () => {
  renderMembers();
  await screen.findByText("김관리");

  const region = await screen.findByRole("region", { name: "직원 목록" });
  expect(region).toHaveAttribute("tabindex", "0");
  const header = screen.getByRole("columnheader", { name: "관리" });
  const cell = screen
    .getAllByRole("button", { name: "더보기" })[0]!
    .closest("td") as HTMLElement;
  for (const el of [header, cell]) {
    expect(el).toHaveClass("sticky", "right-0");
  }
});

const pick = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const shownNames = () =>
  ["김관리", "이운영", "박초대"].filter((name) => screen.queryByText(name));

// REV-01#19: 엑셀 다운로드, 환불처리 같은 특정 권한을 가진 사람을 가려 볼 수 있다.
test("다운로드 가능을 고르면 다운로드할 수 있는 사람만 남는다", async () => {
  renderMembers();
  await screen.findByText("박초대");

  pick("권한 필터", "download");

  // 수정 가능은 다운로드를 포함한다.
  expect(shownNames()).toEqual(["김관리", "이운영"]);
});

test("메뉴와 수정 가능을 함께 고르면 그 메뉴를 처리할 수 있는 사람만 남는다", async () => {
  renderMembers();
  await screen.findByText("박초대");

  pick("메뉴 필터", "refundRequests");
  pick("권한 필터", "edit");

  expect(shownNames()).toEqual(["김관리"]);
});

test("메뉴만 고르면 그 메뉴에 들어갈 수 있는 사람이 남고, 전체로 되돌리면 모두 보인다", async () => {
  renderMembers();
  await screen.findByText("박초대");

  pick("메뉴 필터", "revenue");
  expect(shownNames()).toEqual(["김관리", "이운영"]);

  pick("메뉴 필터", "");
  expect(shownNames()).toEqual(["김관리", "이운영", "박초대"]);
});

test("초성으로 검색하면 맞는 사람만 남는다", async () => {
  renderMembers();
  await screen.findByText("김관리");

  fireEvent.change(screen.getByLabelText("관리자 검색"), {
    target: { value: "ㅇㅇㅇ" },
  });

  expect(screen.getByText("이운영")).toBeInTheDocument();
  expect(screen.queryByText("김관리")).not.toBeInTheDocument();
});
