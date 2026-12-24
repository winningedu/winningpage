// 멘토 신청의 연락처 원본은 서버 API 로만 받는다(A4, A5, REV-01#16.3).

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({
    requestAccess: (options: { onGranted: () => void }) => options.onGranted(),
    gate: null,
  }),
}));

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsv: csv.downloadCsv,
}));

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

vi.mock("@/pages/admin/shared/AdminEngine", () => ({
  AdminTable: () => <div />,
}));

import {
  app1,
  BASE,
  ID1,
  PATH,
  renderMentor,
} from "@/pages/admin/mentor/testKit";

const MASKED = { phone: "010-****-2222", email: "me****@example.com" };
const ORIGINAL = { phone: "010-1111-2222", email: "mentor@example.com" };

beforeEach(() => {
  http.get.mockImplementation((path: string) => ({
    json: async (schema: { parse: (v: unknown) => unknown }) => {
      const routes: Record<string, unknown> = {
        [BASE]: { items: [{ ...app1, ...MASKED }], total: 1 },
        [`${BASE}/export`]: {
          items: [
            { ...app1, ...ORIGINAL },
            { ...app1, id: "other", ...ORIGINAL },
          ],
        },
        [`${BASE}/${ID1}`]: { ...app1, ...MASKED },
        [`${BASE}/${ID1}/contact`]: ORIGINAL,
      };
      if (!(path in routes)) throw new Error(`응답이 없는 경로: ${path}`);
      return schema.parse(routes[path]);
    },
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("멘토 신청 연락처 원본", () => {
  test("상세는 가린 값을 보이고, 해제하면 원본을 보인다 (A4)", async () => {
    renderMentor(`${PATH}/${ID1}`);
    expect(await screen.findByText(MASKED.phone)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "마스킹 해제" }));

    expect(await screen.findByText(ORIGINAL.phone)).toBeInTheDocument();
    expect(screen.getByText(ORIGINAL.email)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "개인정보 마스킹" }));
    expect(screen.queryByText(ORIGINAL.phone)).toBeNull();
  });

  test("다운로드는 화면의 검색어로 받은 export 원본을 그대로 담는다 (A5)", async () => {
    renderMentor(`${PATH}?q=kim`);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "엑셀 다운로드" }),
      ).toBeEnabled(),
    );
    await waitFor(() => expect(http.get).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok, 0));

    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));

    await waitFor(() => expect(csv.downloadCsv).toHaveBeenCalled());
    expect(http.get).toHaveBeenCalledWith(`${BASE}/export`, {
      searchParams: { q: "kim" },
    });
    expect(csv.downloadCsv.mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({ id: ID1, phone: ORIGINAL.phone }),
      expect.objectContaining({ id: "other", phone: ORIGINAL.phone }),
    ]);
  });
});
