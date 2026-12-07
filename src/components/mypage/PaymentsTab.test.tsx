// 학생 신청 내역 탭: 신청 상세 모달의 신청자, 결제담당 이름을 /api/mypage/* 로 읽는다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    }),
  get: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: false }, company: {} },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.json((...args) => mocks.get(...args)) },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import { ApiError } from "@/lib/http/client";
import PaymentsTab from "./PaymentsTab";

const PROFILE = {
  id: "student-1",
  name: "김학생",
  email: null,
  phone: null,
  guardian_phone: null,
  region: null,
  school_type: null,
  school_name: null,
  member_type: "student",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "Asia/Seoul",
  marketing_agreed: null,
  ads_agreed: null,
};

const PARENTS = {
  items: [
    {
      link_id: "l1",
      link_status: "approved",
      linked_at: "2026-11-01T00:00:00Z",
      parent_name: "김학부모",
    },
  ],
};

const ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  created_at: "2026-11-02T00:00:00Z",
  status: "pending",
  approval_status: "requested",
};

function renderTab() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <PaymentsTab orders={[ORDER]} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/profile") return PROFILE;
    if (path === "mypage/student-parent") return PARENTS;
    throw new Error(`unexpected ${path}`);
  });
});

describe("PaymentsTab 신청자와 결제담당 이름", () => {
  it("본인 이름과 연결된 학부모 이름을 서버 경로로 읽어 상세 모달에 보여준다", async () => {
    renderTab();
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/student-parent",
        expect.anything(),
      ),
    );
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(await screen.findByText("김학생(학생)")).toBeInTheDocument();
    expect(screen.getByText("김학부모 학부모님")).toBeInTheDocument();
  });

  it("학부모 조회가 실패해도 본인 이름은 보여주고 결제담당은 기본 문구다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/profile") return PROFILE;
      throw new ApiError({ status: 500, code: "X", detail: "boom" });
    });
    renderTab();
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(await screen.findByText("김학생(학생)")).toBeInTheDocument();
    expect(screen.getByText("학부모님")).toBeInTheDocument();
  });
});
