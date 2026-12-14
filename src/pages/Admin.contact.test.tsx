// 가린 섹션의 연락처 원본은 서버 API 로만 받는다(A4, A5, REV-01#16.3).

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MASKED = { phone: "010-****-2222", email: "co*****@example.com" };
const ORIGINAL = { phone: "010-1111-2222", email: "consult@example.com" };

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({
    items: [
      { id: "c1", name: "김상담", ...MASKED },
      { id: "c2", name: "이상담", ...MASKED },
    ],
    total: 2,
  })),
  fetchSectionContact: vi.fn(async () => ORIGINAL),
  fetchExportChunk: vi.fn(async (_key: string, from: number) =>
    from === 0
      ? { items: [{ id: "c2", name: "이상담", ...ORIGINAL }], next: 1 }
      : { items: [{ id: "c1", name: "김상담", ...ORIGINAL }], next: null },
  ),
}));

vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({
    requestAccess: (options: { onGranted: () => void }) => options.onGranted(),
    gate: null,
  }),
}));

vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsv: vi.fn(),
}));

import { Toaster, toast } from "@/components/ui/toast";
import { AdminSectionRoute } from "@/pages/Admin";
import {
  fetchExportChunk,
  fetchSectionContact,
} from "@/pages/admin/engine/api";
import { TestQueryProvider } from "@/pages/admin/engine/testQuery";
import { downloadCsv } from "@/pages/admin/shared/csvExport";

function renderSection() {
  return render(
    <TestQueryProvider>
      <MemoryRouter initialEntries={["/admin/premiumConsults"]}>
        <AdminSectionRoute section="premiumConsults" />
        <Toaster />
      </MemoryRouter>
    </TestQueryProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  toast.close();
  vi.clearAllMocks();
});

describe("상담 신청 연락처 원본", () => {
  it("줄의 번호 보기는 그 줄만 원본으로 바꾸고 다시 누르면 가린다 (A4)", async () => {
    renderSection();
    await screen.findByText("김상담");

    const [first] = screen.getAllByRole("button", { name: "번호 보기" });
    fireEvent.click(first as HTMLElement);

    expect(await screen.findByText(ORIGINAL.phone)).toBeInTheDocument();
    expect(fetchSectionContact).toHaveBeenCalledWith("premiumConsults", "c1");
    expect(screen.getAllByText(MASKED.phone)).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "번호 가리기" }));
    expect(screen.queryByText(ORIGINAL.phone)).toBeNull();
  });

  it("다운로드는 서버 export 원본을 화면 순서로 내보낸다 (A5)", async () => {
    renderSection();
    await screen.findByText("김상담");

    fireEvent.click(screen.getByRole("button", { name: /엑셀 다운로드/ }));

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(fetchExportChunk).toHaveBeenCalledTimes(2);
    expect(vi.mocked(downloadCsv).mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({ id: "c1", phone: ORIGINAL.phone }),
      expect.objectContaining({ id: "c2", phone: ORIGINAL.phone }),
    ]);
  });
});
