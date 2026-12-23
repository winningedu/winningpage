// 회원 상세 결제내역 탭의 환불 신청 표(REV-02#9). 환불 신청 목록과 같은 칸을 보인다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

vi.mock("@/pages/admin/shared/AdminEngine", () => ({
  AdminTable: ({
    rows,
    onEdit,
  }: {
    rows: { id: string; name: string }[];
    onEdit: (row: unknown) => void;
  }) => (
    <div>
      {rows.map((row) => (
        <button key={row.id} type="button" onClick={() => onEdit(row)}>
          {`열기 ${row.name}`}
        </button>
      ))}
    </div>
  ),
}));

import { toast } from "@/components/ui/toast";
import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const KIM = {
  id: "p-student",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
};

function mockServer(overrides: Record<string, unknown> = {}) {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/links": { items: [] },
    "admin/members/p-student/orders": { items: [] },
    "admin/members/p-student/refunds": {
      items: [
        {
          id: 12,
          order_id: "o-9",
          amount: 8000,
          reason: "단순 변심",
          status: "reviewing",
          created_at: "2026-11-02T01:00:00Z",
          completed_at: null,
        },
      ],
    },
    "admin/tenant-options": { items: [] },
    ...overrides,
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockServer();
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

async function openDetail() {
  renderMembers();
  fireEvent.click(await screen.findByRole("button", { name: "열기 김학생" }));
}

test("결제내역 탭에 그 회원의 환불 신청이 상태 라벨과 함께 보인다", async () => {
  await openDetail();
  fireEvent.click(await screen.findByRole("tab", { name: "결제내역" }));

  const region = await screen.findByRole("region", { name: "환불 신청" });
  for (const name of [
    "번호",
    "주문번호",
    "환불 신청 금액",
    "신청 사유",
    "상태",
    "환불 신청일",
    "환불 처리일",
  ]) {
    expect(
      within(region).getByRole("columnheader", { name }),
    ).toBeInTheDocument();
  }
  expect(within(region).getByText("o-9")).toBeInTheDocument();
  expect(within(region).getByText("단순 변심")).toBeInTheDocument();
  expect(within(region).getByText("검토중")).toBeInTheDocument();
  expect(http.get).toHaveBeenCalledWith(
    "admin/members/p-student/refunds",
    expect.anything(),
  );
});

test("환불 신청이 없으면 빈 안내를 보인다", async () => {
  mockServer({ "admin/members/p-student/refunds": { items: [] } });
  await openDetail();
  fireEvent.click(await screen.findByRole("tab", { name: "결제내역" }));

  expect(
    await screen.findByText("환불 신청 내역이 없습니다."),
  ).toBeInTheDocument();
});
