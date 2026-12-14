// 위닝 마이페이지 쿠폰 칸(CPN-02#4): 서비스 제공 쿠폰 받기와 코드 입력.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CouponsTab from "@/components/mypage/CouponsTab";
import { ApiError } from "@/lib/http/client";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "me" }),
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const wrap =
    (fn: (...args: unknown[]) => Promise<unknown>) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    });
  return {
    ...(await importOriginal<typeof import("@/lib/http/client")>()),
    api: {
      get: (...args: unknown[]) => wrap(mocks.get)(...args),
      post: (...args: unknown[]) => wrap(mocks.post)(...args),
    },
  };
});

const row = (
  student: string | null,
  claimed = false,
  extra: Record<string, unknown> = {},
) => ({
  coupon_id: "c1",
  title: "무료 진단 쿠폰",
  service_program_key: "diagnose",
  service_sessions: 1,
  service_months: null,
  valid_until: null,
  student_id: student,
  student_name: student ? `${student} 학생` : null,
  claimed,
  ...extra,
});

const child = (id: string, status = "approved") => ({
  link_id: `l-${id}`,
  student_profile_id: id,
  link_status: status,
  linked_at: null,
  student_name: `${id} 학생`,
  school_type: null,
  school_name: null,
  services: [],
});

function serve(items: unknown[], children: unknown[] = []) {
  mocks.get.mockImplementation(async (path: string) =>
    path === "mypage/children" ? { items: children } : { items },
  );
}

const renderTab = (isParent: boolean) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CouponsTab isParent={isParent} />
    </QueryClientProvider>,
  );

const claimButton = () => screen.getByRole("button", { name: "받기" });

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
});

describe("CouponsTab", () => {
  it("학생은 받을 수 있는 쿠폰과 코드 입력, 할인 쿠폰 안내를 보고 본인으로 받는다 (CPN-02#4.17)", async () => {
    serve([row("me", false, { service_months: 3 })]);
    mocks.post.mockResolvedValue({ status: "claimed" });
    renderTab(false);

    expect(await screen.findByText("무료 진단 쿠폰")).toBeVisible();
    expect(screen.getByText("할인 쿠폰은 결제 화면에서 보여요")).toBeVisible();
    expect(screen.getByText("학습진단 1회, 받은 날부터 3개월")).toBeVisible();
    expect(screen.getByLabelText("쿠폰 코드")).toBeVisible();

    fireEvent.click(claimButton());

    expect(await screen.findByText("쿠폰을 받았어요.")).toBeVisible();
    expect(mocks.post).toHaveBeenCalledWith("mypage/service-coupons/claim", {
      json: { student_id: "me", coupon_id: "c1" },
    });
  });

  it("코드를 넣어 받는다 (CPN-05#3.2)", async () => {
    serve([]);
    mocks.post.mockResolvedValue({ status: "claimed" });
    renderTab(false);

    fireEvent.change(await screen.findByLabelText("쿠폰 코드"), {
      target: { value: "SVC1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "코드 받기" }));

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("mypage/service-coupons/claim", {
        json: { student_id: "me", code: "SVC1" },
      }),
    );
  });

  it("자녀가 하나면 미리 골라 그 자녀로 받는다 (CPN-02#4.19)", async () => {
    serve([row("kid")], [child("kid"), child("wait", "pending")]);
    mocks.post.mockResolvedValue({ status: "claimed" });
    renderTab(true);

    await screen.findByText("무료 진단 쿠폰");
    await waitFor(() =>
      expect(screen.getByLabelText("받을 자녀")).toHaveValue("kid"),
    );
    fireEvent.click(claimButton());

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("mypage/service-coupons/claim", {
        json: { student_id: "kid", coupon_id: "c1" },
      }),
    );
  });

  it("자녀가 여럿이면 고르기 전에는 받을 수 없고, 받은 자녀를 고르면 받음으로 막힌다 (CPN-02#4.19)", async () => {
    serve([row("a", true), row("b")], [child("a"), child("b")]);
    renderTab(true);

    await screen.findByText("무료 진단 쿠폰");
    await screen.findByRole("option", { name: "a 학생" });
    expect(claimButton()).toBeDisabled();

    fireEvent.change(screen.getByLabelText("받을 자녀"), {
      target: { value: "a" },
    });
    expect(screen.getByRole("button", { name: "받음" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("받을 자녀"), {
      target: { value: "b" },
    });
    expect(claimButton()).toBeEnabled();
  });

  it("자녀 없는 학부모는 안내를 보고 받지 못한다 (CPN-02#4.20)", async () => {
    serve([row(null)], []);
    renderTab(true);

    expect(
      await screen.findByText("연결된 자녀가 있어야 받을 수 있어요"),
    ).toBeVisible();
    expect(await screen.findByText("무료 진단 쿠폰")).toBeVisible();
    expect(claimButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "코드 받기" })).toBeDisabled();
  });

  it("거절 사유를 서버 문구 그대로 보인다 (CPN-02#4.27)", async () => {
    serve([row("me")]);
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "SERVICE_COUPON_SOLD_OUT",
        detail: "발급 수량이 모두 소진되었습니다.",
      }),
    );
    renderTab(false);

    await screen.findByText("무료 진단 쿠폰");
    fireEvent.click(claimButton());

    expect(
      await screen.findByText("발급 수량이 모두 소진되었습니다."),
    ).toBeVisible();
  });
});
