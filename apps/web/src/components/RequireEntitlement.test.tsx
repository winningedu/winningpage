import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RequireEntitlement from "@/components/RequireEntitlement";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { saveEntry } from "@/lib/premium-entry/state";
import { queryClient } from "@/lib/queryClient";

const siteState = vi.hoisted(() => ({ tenantServiceGate: false }));
const fetchEntitlementMock = vi.hoisted(() => vi.fn());

vi.mock("@/config/site", () => ({
  site: { features: siteState },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1", isReady: true }),
}));
vi.mock("@/lib/entitlement", () => ({
  fetchEntitlement: fetchEntitlementMock,
}));

const denied = (tenantReason: string | null) => ({
  allowed: false,
  quotaRemaining: null,
  quotaTotal: null,
  planEndsAt: null,
  planLabel: null,
  tenantReason,
  limitKind: null,
});

function testQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderGuard() {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <MemoryRouter initialEntries={["/app/growth"]}>
        <Routes>
          <Route
            path="/app/growth"
            element={
              <RequireEntitlement serviceKey="growth">
                <p>안쪽 화면</p>
              </RequireEntitlement>
            }
          />
          <Route path="/pricing" element={<p>결제 페이지</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
  fetchEntitlementMock.mockReset();
});
afterEach(cleanup);

describe("RequireEntitlement forbidden", () => {
  it("위닝은 결제 페이지로 보낸다", async () => {
    siteState.tenantServiceGate = false;
    fetchEntitlementMock.mockResolvedValue(denied(null));
    renderGuard();
    expect(await screen.findByText("결제 페이지")).toBeInTheDocument();
  });

  it("본 사이트의 프리미엄 회원은 서버가 준 사유를 보이고 결제 페이지로 가지 않는다", async () => {
    siteState.tenantServiceGate = false;
    fetchEntitlementMock.mockResolvedValue(denied("disabled"));
    renderGuard();
    expect(
      await screen.findByText("기관에서 제공하지 않는 서비스예요."),
    ).toBeInTheDocument();
    expect(screen.queryByText("결제 페이지")).not.toBeInTheDocument();
  });

  it("스쿨멘토는 이동하지 않고 사유 문구를 보인다", async () => {
    siteState.tenantServiceGate = true;
    fetchEntitlementMock.mockResolvedValue(denied("outside_period"));
    renderGuard();
    expect(
      await screen.findByText(
        "지금은 기관의 서비스 이용 기간이 아니에요. 선생님께 문의해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("결제 페이지")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("스쿨멘토 기타 소속은 소속코드 입력 버튼을 보인다", async () => {
    siteState.tenantServiceGate = true;
    fetchEntitlementMock.mockResolvedValue(denied("catch_all"));
    renderGuard();
    expect(
      await screen.findByRole("button", { name: "소속코드 입력" }),
    ).toBeInTheDocument();
  });
});

describe("RequireEntitlement 진입 중", () => {
  beforeEach(() => saveEntry(ENTRY_A));
  afterEach(() => sessionStorage.clear());

  it("학생에게 이용권이 없어도 결제 페이지로 보내지 않는다", async () => {
    siteState.tenantServiceGate = false;
    fetchEntitlementMock.mockResolvedValue(denied(null));
    renderGuard();
    expect(
      await screen.findByText("이 학생은 지금 이 서비스를 이용할 수 없어요."),
    ).toBeInTheDocument();
    expect(screen.queryByText("결제 페이지")).not.toBeInTheDocument();
  });

  it("기관 사유 안내에 소속코드 입력을 두지 않는다", async () => {
    siteState.tenantServiceGate = true;
    fetchEntitlementMock.mockResolvedValue(denied("catch_all"));
    renderGuard();
    await waitFor(() =>
      expect(screen.queryByText("이용 가능 여부 확인 중...")).toBeNull(),
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
