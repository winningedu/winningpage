// @vitest-environment jsdom
// 학생 A에서 B로 바꾼 뒤와 나간 뒤의 화면. 문서를 새로 여는 것은 모듈을 새로 읽어 흉내 낸다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ENTRY_A,
  ENTRY_B,
  json,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => {},
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));
vi.mock("@/context/SessionContext", () => ({
  useSession: () => ({ userId: "c1" }),
}));
vi.mock("@/components/goal/GoalPageHeader", () => ({ default: () => null }));

const reports = (subject: string) => ({
  timeZone: "Asia/Seoul",
  items: [
    {
      sessionId: subject,
      completedAt: "2026-09-30T00:00:00.000Z",
      area: "subject",
      subject,
      activityName: null,
      topicTitle: `${subject} 주제`,
      linkKind: "followup",
      score: 80,
      label: "ready_with_minor_edits",
    },
  ],
  open: null,
  archived: [],
});

// 서버처럼 진입 헤더로 누구의 목록인지 정한다. 헤더가 없으면 컨설턴트 본인의 것이다.
function server(request: Request) {
  const { pathname } = new URL(request.url);
  const header = request.headers.get("X-Premium-Entry");
  if (pathname.endsWith("/console/entry/start")) return json(ENTRY_B);
  if (pathname.endsWith("/console/entry/end")) return json({ ended: true });
  if (pathname.endsWith("/student-profile/name")) return json({ name: "담임" });
  if (pathname.endsWith("/inquiry/reports"))
    return json(
      reports(
        header === ENTRY_A.sessionId
          ? "가과목"
          : header === ENTRY_B.sessionId
            ? "나과목"
            : "담임과목",
      ),
    );
  return json({}, 500);
}

/** 새 문서 하나. 적던 글의 자동 저장까지 화면과 함께 뜬다. */
async function openDocument(draft: string) {
  vi.resetModules();
  const shell = await import("@/components/inquiry/InquiryShellContext");
  const { default: ReportsPage } = await import("@/pages/inquiry/ReportsPage");
  const { useDebouncedAutosave } = await import(
    "@/components/performance/step5/useDebouncedAutosave"
  );
  const { api } = await import("@/lib/http/client");
  const actions = await import("@/lib/premium-entry/actions");

  function Draft({ value }: { value: string }) {
    useDebouncedAutosave({
      value,
      enabled: true,
      onSave: (text) => api.put("performance/submission", { json: { text } }),
    });
    return <p>{value}</p>;
  }
  function Name() {
    return <p>이름 {shell.useInquiryShell().studentName}</p>;
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (value: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <shell.InquiryShellProvider>
          <Name />
          <ReportsPage />
          <Draft value={value} />
        </shell.InquiryShellProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(""));
  view.rerender(tree(draft));
  return { ...view, ...actions };
}

let fetchSpy: ReturnType<typeof stubFetch>;

const savedDrafts = () =>
  fetchSpy.mock.calls.filter(([request]) => request.method === "PUT");

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
  stubLocation();
  fetchSpy = stubFetch(server);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("학생을 바꾸거나 나간 화면", () => {
  test("B로 바꾸면 A의 이름, 목록, 적던 글이 나오지도 저장되지도 않는다", async () => {
    const first = await openDocument("가학생의 글");
    await screen.findAllByText(/가과목 주제/);
    expect(screen.getByText("이름 가학생")).toBeInTheDocument();

    await first.startStudentEntry({
      studentId: "3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a",
      service: "심화탐구",
    });
    first.unmount();
    await openDocument("");

    await screen.findAllByText(/나과목 주제/);
    expect(screen.getByText("이름 나학생")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/가학생|가과목/);
    expect(savedDrafts()).toEqual([]);
  });

  test("나가면 A의 이름, 목록, 적던 글이 나오지도 저장되지도 않는다", async () => {
    const first = await openDocument("가학생의 글");
    await screen.findAllByText(/가과목 주제/);

    await first.leaveStudentEntry();
    first.unmount();
    await openDocument("");

    await screen.findAllByText(/담임과목 주제/);
    await waitFor(() =>
      expect(screen.getByText("이름 담임")).toBeInTheDocument(),
    );
    expect(document.body).not.toHaveTextContent(/가학생|가과목/);
    expect(savedDrafts()).toEqual([]);
  });
});
