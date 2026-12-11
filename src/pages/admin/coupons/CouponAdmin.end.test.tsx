// 쿠폰 목록의 종료하기(CPN-01#14)와 삭제를 두지 않는 것(CPN-01#16).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/coupons/fakeApi";
import {
  couponRow,
  listBody,
  renderCoupons,
} from "@/pages/admin/coupons/testKit";

const ENDED_ROW = {
  ...couponRow,
  is_active: false,
  ended_at: "2026-12-01T00:00:00Z",
};

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
  on("POST", "admin/coupons/c1/end", ENDED_ROW);
});

const endButton = () => screen.findByRole("button", { name: "종료하기" });

test("종료하기를 누르면 쿠폰명과 결과를 적은 확인 창이 뜨고 취소하면 아무것도 보내지 않는다", async () => {
  renderCoupons();
  fireEvent.click(await endButton());

  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("선물 쿠폰");
  expect(dialog).toHaveTextContent("더 이상 쓸 수 없습니다");
  expect(
    within(dialog).getByRole("button", { name: "종료하기" }),
  ).toBeVisible();

  fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(callsTo("POST", "admin/coupons/c1/end")).toHaveLength(0);
});

test("확인하면 종료를 보내고 다시 받은 목록의 상태가 종료다", async () => {
  renderCoupons();
  fireEvent.click(await endButton());
  const dialog = await screen.findByRole("alertdialog");

  on("GET", "admin/coupons", listBody({ items: [ENDED_ROW] }));
  fireEvent.click(within(dialog).getByRole("button", { name: "종료하기" }));

  expect(await screen.findByText("종료")).toBeVisible();
  expect(callsTo("POST", "admin/coupons/c1/end")).toHaveLength(1);
});

test("종료가 실패하면 수정 실패를 알리고 행은 그대로다", async () => {
  on("POST", "admin/coupons/c1/end", () => {
    throw new FakeApiError(500, "INTERNAL_ERROR");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  renderCoupons();
  fireEvent.click(await endButton());
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "종료하기" }));

  expect((await screen.findAllByText("수정 실패")).length).toBeGreaterThan(0);
  expect(screen.getByText("진행 중")).toBeVisible();
});

test("종료한 쿠폰에는 수정과 종료하기가 없다", async () => {
  on("GET", "admin/coupons", listBody({ items: [ENDED_ROW] }));
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
  expect(screen.queryByRole("button", { name: "종료하기" })).toBeNull();
});

// CPN-01#12.2. 임시저장 쿠폰의 종료 뜻은 정해지지 않아(CPN-Q13) 서버의 거절을 그대로 알린다.
test("임시저장 쿠폰의 종료하기는 서버가 거절한 사유를 알린다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, is_draft: true, is_active: false }],
    }),
  );
  on("POST", "admin/coupons/c1/end", () => {
    throw new FakeApiError(409, "COUPON_DRAFT");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  renderCoupons();
  fireEvent.click(await endButton());
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "종료하기" }));

  expect(
    (await screen.findAllByText("임시저장한 쿠폰은 종료할 수 없습니다."))
      .length,
  ).toBeGreaterThan(0);
});

test("보기 권한에는 종료하기가 없다", async () => {
  renderCoupons("/admin/coupons", false);
  await screen.findByText("선물 쿠폰");
  expect(screen.queryByRole("button", { name: "종료하기" })).toBeNull();
});

test("어느 상태의 쿠폰에도 삭제 버튼은 없다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        couponRow,
        { ...ENDED_ROW, id: "c2", slug: "gift-2" },
        {
          ...couponRow,
          id: "c3",
          slug: "gift-3",
          is_draft: true,
          is_active: false,
        },
      ],
    }),
  );
  renderCoupons();
  await screen.findAllByRole("button", { name: "종료하기" });
  expect(screen.queryByRole("button", { name: /삭제/ })).toBeNull();
});

test("종료한 쿠폰을 저장하면 종료한 쿠폰은 수정할 수 없다고 알린다", async () => {
  const row = { ...couponRow, valid_from: "2026-09-01" };
  on("GET", "admin/coupons", listBody({ items: [row] }));
  on("GET", "admin/coupons/c1", row);
  on("PATCH", "admin/coupons/c1", () => {
    throw new FakeApiError(409, "COUPON_ENDED");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  renderCoupons("/admin/coupons/c1/edit");
  fireEvent.click(await screen.findByRole("button", { name: "저장" }));

  expect(
    (await screen.findAllByText("종료한 쿠폰은 수정할 수 없습니다.")).length,
  ).toBeGreaterThan(0);
});
