import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
}));

// 어떤 체인이든 끝에서 await 하면 state.rows 를 돌려주는 가짜 supabase.
function listChain() {
  const proxy: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (resolve: (value: unknown) => void) =>
            resolve({
              data: state.rows,
              count: state.rows.length,
              error: null,
            });
        }
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => listChain(),
    rpc: () => listChain(),
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({
    items: state.rows,
    total: state.rows.length,
  })),
  fetchExportChunk: vi.fn(async () => ({ items: state.rows, next: null })),
}));

const writeAdminAccessLog = vi.hoisted(() => vi.fn());

vi.mock("@/lib/adminAccessLog", () => ({
  verifyAdminPassword: async () => ({ ok: true }),
  writeAdminAccessLog,
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsvText: vi.fn(),
  downloadCsv: vi.fn(),
}));

// 실제 설정에는 서버 페이지네이션과 공용 내보내기를 함께 켠 비민감 섹션이 아직 없다.
// 입결정보에 공용 내보내기만 켜서 그 경로를 연다.
vi.mock("@/pages/admin/configs/admission", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/pages/admin/configs/admission")>();
  return {
    ...actual,
    admissionConfigs: {
      ...actual.admissionConfigs,
      admissionResults: {
        ...actual.admissionConfigs.admissionResults,
        excel: true,
      },
    },
  };
});

import { Toaster, toast } from "@/components/ui/toast";
import { AdminSectionRoute } from "@/pages/Admin";
import { fetchExportChunk } from "@/pages/admin/engine/api";
import { TestQueryProvider } from "@/pages/admin/engine/testQuery";
import { downloadCsv, downloadCsvText } from "@/pages/admin/shared/csvExport";

const DONE = "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)";

function renderSection(
  section:
    | "admissionResults"
    | "premiumConsults"
    | "refundRequests"
    | "refundLedger" = "admissionResults",
) {
  return render(
    <TestQueryProvider>
      <MemoryRouter initialEntries={[`/admin/${section}`]}>
        <AdminSectionRoute section={section} />
        <Toaster />
      </MemoryRouter>
    </TestQueryProvider>,
  );
}

const NOTE =
  "3건을 내려받는 중입니다. 건수가 많으면 수십 초 걸릴 수 있으니 이 화면을 벗어나지 마세요.";

beforeEach(() => {
  state.rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
  writeAdminAccessLog.mockResolvedValue({ ok: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function downloadThroughGate() {
  fireEvent.click(await screen.findByRole("button", { name: "엑셀 다운로드" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("사유 (필수)"), {
    target: { value: "송금 확인" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));
  await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
}

// 건수 줄 "전체 3건". 줄은 흐린 글자, 숫자만 강조색이다.
function expectCountLine() {
  const count = screen.getByText("3", { selector: "span.text-primary" });
  expect(count.parentElement).toHaveTextContent("전체 3건");
  expect(count.parentElement).toHaveClass(
    "font-medium",
    "text-muted-foreground",
  );
}

describe("Admin 서버 페이지네이션 내보내기 안내", () => {
  it("시작하면 닫을 때까지 남는 낮은 우선순위 안내를 보이고, 끝나면 닫는다", async () => {
    const addSpy = vi.spyOn(toast, "add");
    const closeSpy = vi.spyOn(toast, "close");
    renderSection();
    // 목록 건수가 도착한 뒤에 눌러야 내보낼 건수가 잡힌다.
    await waitFor(expectCountLine);

    fireEvent.click(
      await screen.findByRole("button", { name: "엑셀 다운로드" }),
    );

    await waitFor(() => expect(downloadCsvText).toHaveBeenCalledTimes(1));
    expect(addSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "info",
        priority: "low",
        timeout: 0,
        title: NOTE,
      }),
    );
    const id = addSpy.mock.results[0]?.value;
    expect(closeSpy).toHaveBeenCalledWith(id);
    // REV-01#18.5
    expect(await screen.findByText(DONE)).toBeInTheDocument();
  });

  // REV-02#8.1, REV-03#3.2, REV-04#9.1: 게이트를 거친 목록 내려받기도 성공을 알린다.
  it.each(["refundRequests", "refundLedger"] as const)(
    "%s 목록을 게이트를 거쳐 내려받으면 성공 안내를 보인다",
    async (section) => {
      renderSection(section);
      await waitFor(expectCountLine);

      fireEvent.click(
        await screen.findByRole("button", { name: "엑셀 다운로드" }),
      );
      const dialog = await screen.findByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("사유 (필수)"), {
        target: { value: "송금 확인" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));

      expect(await screen.findByText(DONE)).toBeInTheDocument();
      expect(downloadCsv).toHaveBeenCalledTimes(1);
    },
  );

  // REV-01#18: 내려받기 권한이 없으면 서버가 기록을 거부하고 파일도 안내도 나가지 않는다.
  it.each(["refundRequests", "refundLedger"] as const)(
    "%s 접근 기록이 권한 거부면 파일을 만들지 않고 사유를 보인다",
    async (section) => {
      const denied = "내려받을 권한이 없습니다.";
      writeAdminAccessLog.mockResolvedValue({ ok: false, message: denied });
      renderSection(section);
      await waitFor(expectCountLine);

      fireEvent.click(
        await screen.findByRole("button", { name: "엑셀 다운로드" }),
      );
      const dialog = await screen.findByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("사유 (필수)"), {
        target: { value: "송금 확인" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));

      expect(await within(dialog).findByText(denied)).toBeInTheDocument();
      expect(downloadCsv).not.toHaveBeenCalled();
      expect(screen.queryByText(DONE)).not.toBeInTheDocument();
    },
  );

  // 정정 한 건은 뷰에서 같은 id 의 두 줄(corrected, correction)이 된다.
  it("refundLedger 는 id 가 같은 줄을 source 로 가려 화면 순서로 한 번씩 담는다", async () => {
    const listed = [
      { id: 7, source: "corrected", refund_amount: 50000 },
      { id: 7, source: "correction", refund_amount: -50000 },
      { id: 7, source: "request", refund_amount: 30000 },
      { id: 7, source: "manual", refund_amount: 20000 },
    ].map((row) => ({ ...row, reason_label: `목록 ${row.source}` }));
    const exported = [...listed]
      .reverse()
      .map((row) => ({ ...row, reason_label: `원본 ${row.source}` }));
    state.rows = listed;
    vi.mocked(fetchExportChunk).mockResolvedValueOnce({
      items: exported,
      next: null,
    });
    renderSection("refundLedger");
    await screen.findByText("목록 manual");

    await downloadThroughGate();

    expect(vi.mocked(downloadCsv).mock.calls[0]?.[1]).toEqual(
      [...exported].reverse(),
    );
  });

  it("source 가 없는 premiumConsults 는 id 로 원본 줄을 골라 화면 순서로 담는다", async () => {
    state.rows = [
      { id: "c1", name: "김**" },
      { id: "c2", name: "이**" },
    ];
    const exported = [
      { id: "c2", name: "이원본" },
      { id: "c1", name: "김원본" },
    ];
    vi.mocked(fetchExportChunk).mockResolvedValueOnce({
      items: exported,
      next: null,
    });
    renderSection("premiumConsults");
    await screen.findByText("김**");

    await downloadThroughGate();

    expect(vi.mocked(downloadCsv).mock.calls[0]?.[1]).toEqual(
      [...exported].reverse(),
    );
  });
});
