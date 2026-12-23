// 온라인문의 관리 목록의 "새 문의 알림 받는 직원" 칸. 고른 직원 표시, 여럿 고르기와 저장, 충돌, 읽기 전용.

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { QNA_ADMIN_ERROR } from "@winning/shared/qna/admin.js";
import { toast } from "@/components/ui/toast";
import { LIST, listBody, renderQna } from "@/pages/admin/qna/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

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

const toastTitle = () =>
  document.querySelector('[data-slot="toast-title"]')?.textContent;

test("편집 권한이면 후보 전체를 체크박스로 보이고 고른 직원이 체크돼 있다", async () => {
  renderQna();

  const checks = await screen.findAllByRole("checkbox");
  expect(checks.map((box) => (box as HTMLInputElement).checked)).toEqual([
    true,
    true,
    false,
  ]);
  expect(screen.getByRole("checkbox", { name: "박관리" })).not.toBeChecked();
});

test("직원을 더 골라 저장하면 PUT 으로 받은 updatedAt 과 고른 id 를 보내고 알린다", async () => {
  on("PUT", RECIPIENTS, {
    items: [STAFF[1], STAFF[0], STAFF[2]],
    updatedAt: "2026-12-01 00:00:02.123456+00",
  });
  renderQna();

  fireEvent.click(await screen.findByRole("checkbox", { name: "박관리" }));
  fireEvent.click(screen.getByRole("button", { name: "알림 받는 직원 저장" }));

  await waitFor(() =>
    expect(toastTitle()).toBe("알림 받는 직원을 저장했어요."),
  );
  expect(callsTo("PUT", RECIPIENTS)[0]?.options.json).toEqual({
    updatedAt: "2026-12-01 00:00:01.123456+00",
    ids: [STAFF[1]?.id, STAFF[0]?.id, STAFF[2]?.id],
  });
});

test("다른 관리자가 먼저 저장했으면(409) 경고만 알리고 고른 채로 둔다", async () => {
  on("PUT", RECIPIENTS, () => {
    throw new FakeApiError(409, QNA_ADMIN_ERROR.STALE);
  });
  renderQna();

  fireEvent.click(await screen.findByRole("checkbox", { name: "박관리" }));
  fireEvent.click(screen.getByRole("button", { name: "알림 받는 직원 저장" }));

  await waitFor(() =>
    expect(toastTitle()).toBe(
      "다른 관리자가 먼저 바꿨어요. 최신 내용을 다시 불러왔어요.",
    ),
  );
  expect(screen.getByRole("checkbox", { name: "박관리" })).toBeChecked();
});

test("모두 빼고 저장하면 빈 목록을 보내 알림을 끈다", async () => {
  on("PUT", RECIPIENTS, { items: [], updatedAt: "2026-12-01 00:00:02+00" });
  renderQna();

  fireEvent.click(await screen.findByRole("checkbox", { name: "김본사" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "이운영" }));
  fireEvent.click(screen.getByRole("button", { name: "알림 받는 직원 저장" }));

  await waitFor(() =>
    expect(toastTitle()).toBe("알림 받는 직원을 저장했어요."),
  );
  expect(callsTo("PUT", RECIPIENTS)[0]?.options.json).toMatchObject({
    ids: [],
  });
});

test("열 명을 고르면 나머지는 더 고를 수 없다", async () => {
  const many = Array.from({ length: 11 }, (_, i) => ({
    id: `00000000-0000-4000-8000-0000000003${String(i).padStart(2, "0")}`,
    name: `직원${i}`,
  }));
  on("GET", ASSIGNEES, { items: many });
  on("GET", RECIPIENTS, {
    items: many.slice(0, 10),
    updatedAt: "2026-12-01 00:00:01+00",
  });
  renderQna();

  expect(
    await screen.findByRole("checkbox", { name: "직원10" }),
  ).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "직원0" })).toBeEnabled();
});
