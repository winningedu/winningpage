// W6a 학생 상세의 추가 반 구역(QA 65). 보기, 더하기, 빼기, 오류 문구를 창을 통해 검증한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import { ToastProvider } from "../Toast";
import { homeroomMe, stubApi } from "../testUtils";
import { ConsoleMeContext } from "../useConsoleMe";
import StudentDetailDialog from "./StudentDetailDialog";

const DETAIL_URL = "GET /api/console/students/detail?studentId=s1";

const SERVICE_KEYS = [
  "diagnosis",
  "goal",
  "growth",
  "performance",
  "selfeval",
  "inquiry",
];

const baseDetail = {
  studentId: "s1",
  name: "김서연",
  joinedAt: "2026-03-02T12:00:00Z",
  lastSeenAt: null,
  flagged: false,
  summaries: Object.fromEntries(SERVICE_KEYS.map((k) => [k, null])),
  enrollment: {
    grade: "고2",
    groupName: null,
    className: "3",
    number: 1,
    homeroomName: "박지훈",
  },
  extraClasses: [] as { classId: string; className: string }[],
  canManageExtraClasses: false,
  history: [],
  services: Object.fromEntries(SERVICE_KEYS.map((k) => [k, false])),
  usage: [],
};

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ConsoleMeContext.Provider
        value={{ me: homeroomMe, reload: async () => {} }}
      >
        <ToastProvider>
          <MemoryRouter>
            <StudentDetailDialog studentId="s1" onClose={() => {}} />
          </MemoryRouter>
        </ToastProvider>
      </ConsoleMeContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("추가 반 구역", () => {
  it("추가 반이 없으면 안내 문구를 보인다", async () => {
    stubApi({ [DETAIL_URL]: { body: baseDetail } });
    renderDialog();
    expect(await screen.findByText("추가 반이 없어요")).toBeTruthy();
  });

  it("추가 반을 칩으로 나열하고 번호 미입력을 붙이며 관리 권한이 없으면 빼기 버튼이 없다", async () => {
    stubApi({
      [DETAIL_URL]: {
        body: {
          ...baseDetail,
          extraClasses: [
            { classId: "c5", className: "5" },
            { classId: "c7", className: "7" },
          ],
        },
      },
    });
    renderDialog();
    expect(await screen.findByText("5반")).toBeTruthy();
    expect(screen.getByText("7반")).toBeTruthy();
    expect(screen.getAllByText("번호 미입력")).toHaveLength(2);
    expect(screen.queryByText("추가 반이 없어요")).toBeNull();
    expect(screen.queryByRole("button", { name: /빼기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "추가" })).toBeNull();
  });
});
