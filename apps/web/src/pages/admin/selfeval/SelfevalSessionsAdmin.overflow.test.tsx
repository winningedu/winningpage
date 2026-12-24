// 자기평가 세션 상세와 이용권 부여 다이얼로그. 끊을 곳 없는 긴 서버 문구, 아이디, 이메일이 창 밖으로 넘치지 않는다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/selfeval/fakeApi")).clientMock,
);

import { FakeApiError, on, resetApi } from "@/pages/admin/selfeval/fakeApi";
import {
  detailBody,
  LIST_PATH,
  listBody,
  renderSelfeval,
} from "@/pages/admin/selfeval/testKit";

const DETAIL_PATH = `${LIST_PATH}/s-1`;
const SEARCH_PATH = "admin/students/search";
const LONG = "a".repeat(200);

beforeEach(() => {
  resetApi();
  on("GET", LIST_PATH, listBody());
});

describe("SelfevalSessionsAdmin 긴 문구", () => {
  test("목록을 읽지 못했을 때 긴 서버 문구가 break-words 로 줄바꿈된다", async () => {
    on("GET", LIST_PATH, () => {
      throw new FakeApiError(400, "VALIDATION_FAILED", LONG);
    });
    renderSelfeval();

    expect((await screen.findByRole("alert")).className).toContain(
      "break-words",
    );
  });

  test("상세를 읽지 못했을 때 긴 서버 문구가 break-words 로 줄바꿈된다", async () => {
    on("GET", DETAIL_PATH, () => {
      throw new FakeApiError(500, "BOOM", LONG);
    });
    renderSelfeval("/admin/selfevalSessions/s-1");

    const dialog = await screen.findByRole("dialog", { name: "세션 상세" });
    expect((await within(dialog).findByRole("alert")).className).toContain(
      "break-words",
    );
  });

  test("상세의 세션 아이디 줄과 이메일이 break-all 로 줄바꿈된다", async () => {
    on(
      "GET",
      DETAIL_PATH,
      detailBody({
        email: `e${LONG}@example.com`,
        session: {
          id: `i${LONG}`,
          status: "completed",
          current_step: 6,
          ledger_id: null,
          ledger_reversed_at: null,
        },
      }),
    );
    renderSelfeval("/admin/selfevalSessions/s-1");

    const dialog = await screen.findByRole("dialog");
    expect(
      (await within(dialog).findByText(`e${LONG}@example.com`)).className,
    ).toContain("break-all");
    expect(
      within(dialog).getByText(new RegExp(`^i${LONG} /`)).className,
    ).toContain("break-all");
  });

  test("이용권 부여에서 고른 학생 줄이 break-all 로 줄바꿈된다", async () => {
    on("GET", SEARCH_PATH, {
      items: [
        {
          id: "p-1",
          name: "김학생",
          email: `k${LONG}@example.com`,
          isAdmin: false,
        },
      ],
    });
    renderSelfeval();
    await screen.findByText("choi@example.com");
    fireEvent.click(screen.getByRole("button", { name: "이용권 부여" }));
    await screen.findByRole("dialog", { name: "이용권 부여" });
    fireEvent.change(screen.getByLabelText("학생 검색"), {
      target: { value: "김" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    fireEvent.click(await screen.findByText(`김학생 / k${LONG}@example.com`));

    expect(screen.getByText(/^선택된 학생:/).className).toContain("break-all");
  });
});
