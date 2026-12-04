// 온라인문의 관리 목록의 "새 문의 알림 받는 직원" 칸. 고른 직원 표시, 여럿 고르기와 저장, 충돌, 읽기 전용.

import "@testing-library/jest-dom/vitest";
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";
import { LIST, listBody, renderQna } from "./testKit";

const RECIPIENTS = "admin/qna/alert-recipients";
const ASSIGNEES = "admin/qna/assignees";
const STAFF = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "김본사" },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "이운영" },
  { id: "00000000-0000-4000-8000-0000000000a3", name: "박관리" },
];

beforeEach(() => {
  resetApi();
  on("GET", `${LIST}?page=1`, listBody([]));
  on("GET", ASSIGNEES, { items: STAFF });
  on("GET", RECIPIENTS, {
    items: [STAFF[1], STAFF[0]],
    updatedAt: "2026-12-01 00:00:01.123456+00",
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  toast.close();
  vi.restoreAllMocks();
});

test("읽기 전용이면 고른 직원 이름과 프로필 안내만 보이고 고르는 칸은 없다", async () => {
  renderQna(undefined, false);

  expect(await screen.findByText("새 문의 알림 받는 직원")).toBeInTheDocument();
  expect(await screen.findByText("이운영, 김본사")).toBeInTheDocument();
  expect(
    screen.getByText(
      "받으려면 직원 프로필에 휴대폰 번호와 시간대가 있어야 해요.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(
    screen.queryByRole("button", { name: "알림 받는 직원 저장" }),
  ).toBeNull();
});
