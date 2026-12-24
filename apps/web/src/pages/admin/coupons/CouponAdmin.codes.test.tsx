// 쿠폰 사용내역 창의 만든 코드 보기와 내보내기(CPN-05#4).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const requestAccess = vi.hoisted(() => vi.fn());

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);
// 사유, 비밀번호, 접근 기록의 순서는 SensitiveActionGate.test 가 확인한다. 여기서는 무엇을 부탁하는지만 본다.
vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({ requestAccess, gate: null }),
}));

import { toast } from "@/components/ui/toast";
import { callsTo, on, resetApi } from "@/pages/admin/coupons/fakeApi";
import { couponRow, renderCoupons } from "@/pages/admin/coupons/testKit";

const randomRow = {
  ...couponRow,
  title: "선물 쿠폰",
  code_shape: "random",
  max_redemptions: 2,
  valid_from: "2026-12-01",
  valid_until: "2026-12-31",
};
const codes = [
  { code: "AAAA-BBBB-CCCC-DDDD" },
  { code: "EEEE-FFFF-GGGG-HHHH" },
];

beforeEach(() => {
  resetApi();
  requestAccess.mockReset();
  on("GET", "admin/coupons/c1", randomRow);
  on("GET", "admin/coupons/c1/redemptions", { items: [] });
  on("GET", "admin/coupons/c1/codes", { items: codes });
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

const open = (canEdit = true) =>
  renderCoupons("/admin/coupons/c1/history", canEdit);

describe("쿠폰 사용내역 창의 만든 코드", () => {
  test("CPN-05#4.2 CPN-01#9.3 무작위 코드 쿠폰의 만든 코드를 보여 준다", async () => {
    open();
    expect(await screen.findByText("AAAA-BBBB-CCCC-DDDD")).toBeVisible();
    expect(screen.getByText("EEEE-FFFF-GGGG-HHHH")).toBeVisible();
    expect(screen.getByRole("region", { name: "만든 코드" })).toBeVisible();
  });

  test("CPN-05#4.2 무작위 코드가 아닌 쿠폰은 코드를 읽지도 보이지도 않는다", async () => {
    on("GET", "admin/coupons/c1", couponRow);
    open();
    await screen.findByText("gift-1");
    expect(callsTo("GET", "admin/coupons/c1/codes")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "내보내기" })).toBeNull();
  });
});

function captureDownload() {
  const blobs: Blob[] = [];
  const names: string[] = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return "blob:csv";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return { blobs, names };
}

const readText = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

const toastTitle = () =>
  document.querySelector('[data-slot="toast-title"]')?.textContent;

describe("만든 코드 내보내기", () => {
  test("CPN-05#4.3 내보내기는 사유와 비밀번호 확인을 거쳐 쿠폰 이름, 코드, 혜택, 사용 기한 CSV 를 받는다", async () => {
    on("GET", "admin/coupons/c1", { ...randomRow, title: "=1+1" });
    const { blobs } = captureDownload();
    open();
    await screen.findByText("AAAA-BBBB-CCCC-DDDD");

    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(requestAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "download",
        resourceKey: "coupons",
        rowCount: 2,
        targetId: "c1",
      }),
    );
    expect(blobs).toHaveLength(0);
    requestAccess.mock.calls[0]?.[0].onGranted();

    const lines = (await readText(blobs[0] as Blob)).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('"쿠폰 이름","코드","혜택","사용 기한"');
    expect(lines[1]).toBe(
      '"\'=1+1","AAAA-BBBB-CCCC-DDDD","1,000원 할인 (0원 이상 구매시)","2026. 12. 01 부터 2026. 12. 31 까지"',
    );
    await waitFor(() => expect(toastTitle()).toContain("CSV 파일이"));
  });

  test("CPN-05#4.3 만든 코드가 없으면 알리고 내려받지 않는다", async () => {
    on("GET", "admin/coupons/c1/codes", { items: [] });
    open();
    await screen.findByRole("region", { name: "만든 코드" });

    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(requestAccess).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(toastTitle()).toBe("내보낼 표 데이터가 없습니다."),
    );
  });

  test("CPN-05#4.3 수정 권한이 없으면 내보내기 버튼이 없다", async () => {
    open(false);
    await screen.findByText("AAAA-BBBB-CCCC-DDDD");
    expect(screen.queryByRole("button", { name: "내보내기" })).toBeNull();
  });
});

test("만든 코드의 건수 줄은 흐린 글자이고 숫자만 강조색이다", async () => {
  open();
  const count = await screen.findByText("2", {
    selector: "span.text-primary",
  });
  expect(count.parentElement).toHaveTextContent("만든 코드 2건");
  expect(count.parentElement).toHaveClass(
    "font-medium",
    "text-muted-foreground",
  );
});
