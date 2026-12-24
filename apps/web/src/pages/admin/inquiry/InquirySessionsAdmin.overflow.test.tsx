// 심화탐구 세션 상세와 이용권 부여 다이얼로그. 끊을 곳 없는 긴 서버 문구와 이메일이 창 밖으로 넘치지 않는다.

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: (await import("@/pages/admin/inquiry/fakeApi")).fakeApi,
}));

import { ApiError } from "@/lib/http/client";
import { on, resetApi } from "@/pages/admin/inquiry/fakeApi";
import {
  archivedItem,
  detailPath,
  LIST,
  listBody,
  renderInquiry,
  sessionItem,
} from "@/pages/admin/inquiry/testKit";

const SEARCH = "admin/students/search";
const RECOVER = "admin/inquiry-recover";
const LONG = "a".repeat(200);

beforeEach(() => {
  resetApi();
  on("GET", LIST, listBody());
});

afterEach(cleanup);

describe("InquirySessionsAdmin 목록 오류", () => {
  test("목록을 읽지 못했을 때 긴 서버 문구가 break-words 로 줄바꿈된다", async () => {
    on("GET", LIST, () => {
      throw new ApiError({
        status: 400,
        code: "INVALID_QUERY",
        detail: LONG,
      });
    });
    renderInquiry();

    expect((await screen.findByRole("alert")).className).toContain(
      "break-words",
    );
  });
});

describe("InquirySessionsAdmin 긴 문구", () => {
  test("상세를 읽지 못했을 때 긴 서버 문구가 break-words 로 줄바꿈된다", async () => {
    on("GET", detailPath("s-1"), () => {
      throw new ApiError({ status: 500, code: "BOOM", detail: LONG });
    });
    renderInquiry("/admin/inquirySessions/s-1");

    const dialog = await screen.findByRole("dialog", { name: "세션 상세" });
    expect((await within(dialog).findByRole("alert")).className).toContain(
      "break-words",
    );
  });

  test("상세의 이슈 목록과 이메일이 줄바꿈된다", async () => {
    on(
      "GET",
      detailPath("s-1"),
      sessionItem({
        email: `e${LONG}@example.com`,
        generation: {
          modes: {
            topic_recommendation: {
              status: "failed",
              attempts: 2,
              startedAt: null,
              finishedAt: null,
              issues: [LONG],
            },
          },
          terminal: null,
        },
      }),
    );
    renderInquiry("/admin/inquirySessions/s-1");

    const dialog = await screen.findByRole("dialog");
    expect(
      (await within(dialog).findByText(`e${LONG}@example.com`)).className,
    ).toContain("break-all");
    expect(within(dialog).getByText(LONG).closest("ul")?.className).toContain(
      "break-words",
    );
  });

  test("복구에 실패했을 때 긴 서버 문구가 break-words 로 줄바꿈된다", async () => {
    on("GET", detailPath("s-1"), archivedItem);
    on("POST", RECOVER, () => {
      throw new ApiError({ status: 409, code: "ALREADY", detail: LONG });
    });
    renderInquiry("/admin/inquirySessions/s-1?status=archived");
    await screen.findByRole("dialog", { name: /김학생/ });

    fireEvent.click(screen.getByRole("button", { name: "실패 세션 복구" }));
    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    expect((await screen.findByText(LONG)).className).toContain("break-words");
  });

  test("이용권 부여에서 고른 학생 줄이 break-all 로 줄바꿈된다", async () => {
    on("GET", SEARCH, {
      items: [
        {
          id: "p-1",
          name: "김학생",
          email: `k${LONG}@example.com`,
          isAdmin: false,
        },
      ],
    });
    renderInquiry();
    await screen.findByText("kim@example.com");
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
